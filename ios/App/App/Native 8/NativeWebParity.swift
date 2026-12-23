import SwiftUI
import MapKit
import CoreImage.CIFilterBuiltins

// Onglets identiques au site (même ordre, mêmes couleurs, mêmes textes) — miroir du port Android
// (android/.../nativeui : SDTabHost, DriverMenuView, EarningsView, InboxView, ReservationsView,
// PrivateClientsView, DiscoverView, FavoriteView, TransportView, RecurringView, RiderMenuView).

// MARK: - Aides

extension Color {
    init(sd hex: UInt32, alpha: Double = 1) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255, opacity: alpha)
    }
}

enum WebTheme {
    static let page = Theme.bg
    static let riderPage = Theme.bg
    static let card = Theme.card
    static let stone = Theme.raised
    static let cardLine = Theme.line
    static let accent = Theme.accent
    static let slate = Theme.muted
    static let grey = Theme.muted
    static let soft = Theme.muted
    static let green = Theme.ok
    static let red = Theme.danger
}

func webParseIso(_ iso: String) -> Date? {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    if let d = f.date(from: iso) { return d }
    f.formatOptions = [.withInternetDateTime]
    return f.date(from: iso)
}

func webFormat(_ date: Date, _ pattern: String) -> String {
    let f = DateFormatter()
    f.locale = Locale(identifier: "fr_FR")
    f.timeZone = TimeZone(identifier: "Europe/Paris")
    f.dateFormat = pattern
    return f.string(from: date)
}

func webFormatIso(_ iso: String, _ pattern: String) -> String {
    guard let d = webParseIso(iso) else { return "" }
    return webFormat(d, pattern)
}

/// Titre de page du site : 30 px gras (chauffeur) ou 25,6 px (passager).
struct WebTitle: View {
    let text: String
    var rider = false
    var body: some View {
        Text(text)
            .font(.system(size: rider ? 25.6 : 30, weight: .bold))
            .tracking(rider ? -0.64 : -0.9)
            .foregroundColor(.white)
    }
}

/// .card : fond sombre, rayon 20, bord doré 26 %.
struct WebCard<Content: View>: View {
    var fill: Color = WebTheme.card
    var padding: CGFloat = 20
    let content: Content
    init(fill: Color = WebTheme.card, padding: CGFloat = 20, @ViewBuilder _ content: () -> Content) {
        self.fill = fill; self.padding = padding; self.content = content()
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) { content }
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(fill)
            .clipShape(RoundedRectangle(cornerRadius: 20))
            .overlay(RoundedRectangle(cornerRadius: 20).stroke(WebTheme.cardLine, lineWidth: 1))
    }
}

/// .btn-primary (pilule dorée en dégradé) et .btn-secondary (rectangle 12 px, blanc 6 %).
struct WebButton: View {
    let title: String
    var icon: String? = nil
    var primary = false
    var danger = false
    var full = true
    var busy = false
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if busy { ProgressView().progressViewStyle(CircularProgressViewStyle(tint: primary ? .black : .white)) }
                else {
                    if let icon = icon { Image(systemName: icon).font(.system(size: 15, weight: .semibold)) }
                    Text(title).font(.system(size: primary ? 16 : 15.2, weight: .semibold))
                }
            }
            .foregroundColor(primary ? .black : (danger ? Color(sd: 0xFF5C5C) : .white))
            .padding(.horizontal, 20).padding(.vertical, 12)
            .frame(minHeight: 48)
            .frame(maxWidth: full ? .infinity : nil)
            .background(
                Group {
                    if primary { Color.white }
                    else { danger ? Color(sd: 0xFF5C5C, alpha: 0.12) : Color.white.opacity(0.06) }
                }
            )
            .clipShape(primary ? SDShape(Capsule()) : SDShape(RoundedRectangle(cornerRadius: 12)))
            .overlay(Group {
                if !primary { RoundedRectangle(cornerRadius: 12).stroke(danger ? Color(sd: 0xFF5C5C, alpha: 0.4) : Color.white.opacity(0.12), lineWidth: 1) }
            })
        }
        .buttonStyle(TapStyle())
        .disabled(busy)
    }
}

/// Forme effacée (AnyShape n'existe qu'à partir d'iOS 16).
struct SDShape: Shape {
    private let make: (CGRect) -> Path
    init<S: Shape>(_ shape: S) { make = { shape.path(in: $0) } }
    func path(in rect: CGRect) -> Path { make(rect) }
}

struct WebSquareIcon: View {
    let icon: String
    var circle = false
    var tint: Color = .white
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 18, weight: .medium)).foregroundColor(tint)
                .frame(width: 44, height: 44)
                .background(WebTheme.stone)
                .clipShape(circle ? SDShape(Circle()) : SDShape(RoundedRectangle(cornerRadius: 14)))
                .overlay((circle ? SDShape(Circle()) : SDShape(RoundedRectangle(cornerRadius: 14))).stroke(circle ? WebTheme.cardLine : Color.white.opacity(0.1), lineWidth: 1))
        }.buttonStyle(TapStyle())
    }
}

struct WebAvatar: View {
    let name: String
    let url: String
    var size: CGFloat = 56
    var body: some View {
        ZStack {
            Circle().fill(Color(sd: 0x1A1A1D))
            Text(String(name.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased())
                .font(.system(size: size * 0.4, weight: .bold)).foregroundColor(.white)
            if let u = URL(string: url), !url.isEmpty {
                AsyncImage(url: u) { img in img.resizable().scaledToFill() } placeholder: { Color.clear }
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .overlay(Circle().stroke(Color(sd: 0xFFFFFF, alpha: 0.36), lineWidth: 1))
    }
}

struct WebSelect: View {
    let options: [(String, String)]
    @Binding var value: String
    var body: some View {
        Menu {
            ForEach(options, id: \.0) { opt in
                Button(opt.1) { value = opt.0 }
            }
        } label: {
            HStack {
                Text(options.first(where: { $0.0 == value })?.1 ?? "").foregroundColor(.white).lineLimit(1)
                Spacer()
                Image(systemName: "chevron.down").foregroundColor(.white)
            }
            .font(.system(size: 15))
            .padding(.horizontal, 14).frame(height: 48)
            .background(Color(sd: 0x1A1A1D))
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.white.opacity(0.12), lineWidth: 1))
        }
    }
}

struct WebInputBox: View {
    var icon: String? = nil
    let value: String
    let placeholder: String
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                if let icon = icon { Image(systemName: icon).foregroundColor(WebTheme.slate).font(.system(size: 16)) }
                Text(value.isEmpty ? placeholder : value).foregroundColor(value.isEmpty ? WebTheme.slate : .white).lineLimit(1)
                Spacer()
            }
            .font(.system(size: 15))
            .padding(.horizontal, 14).frame(height: 48)
            .background(Color(sd: 0x1A1A1D))
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.white.opacity(0.12), lineWidth: 1))
        }.buttonStyle(TapStyle())
    }
}

/// Page défilante des onglets (fond du site, marges 18 px).
struct WebScreen<Content: View>: View {
    var rider = false
    /// Liens de navigation invisibles : hors de la colonne, sinon chacun laisse un vide en haut de la page.
    let links: AnyView?
    let content: Content
    init(rider: Bool = false, links: AnyView? = nil, @ViewBuilder _ content: () -> Content) { self.rider = rider; self.links = links; self.content = content() }
    var body: some View {
        ZStack {
            (rider ? WebTheme.riderPage : WebTheme.page).ignoresSafeArea()
            if let links = links { ZStack { links }.frame(width: 0, height: 0) }
            ScrollView {
                VStack(alignment: .leading, spacing: 16) { content }
                    .padding(.horizontal, rider ? 16 : 18).padding(.top, 12).padding(.bottom, 28)
            }
        }
        .navigationBarHidden(true)
    }
}

// MARK: - Barre d'onglets du site

struct SDTab {
    let title: String
    let icon: String
}

/// Barre du bas du site : passager (pilule dorée 10 % sous l'onglet actif) ou chauffeur (trait doré 22 × 3).
struct SDTabBar: View {
    let tabs: [SDTab]
    @Binding var selected: Int
    let rider: Bool
    var body: some View {
        HStack(spacing: 0) {
            ForEach(tabs.indices, id: \.self) { i in
                let on = i == selected
                Button { selected = i } label: {
                    VStack(spacing: 3) {
                        Capsule().fill(on ? Color(sd: 0xFFFFFF) : Color.clear).frame(width: 22, height: 3)
                        Image(systemName: tabs[i].icon).font(.system(size: rider ? 19 : 20))
                            .foregroundColor(on ? (rider ? Color(sd: 0xFFFFFF) : Color(sd: 0xFFFFFF)) : (rider ? Color(sd: 0xA4A9B4) : Color(sd: 0xFFFFFF, alpha: 0.42)))
                            .frame(height: 24)
                        Text(tabs[i].title).font(.system(size: rider ? 9.75 : 11.2, weight: .medium)).lineLimit(1).minimumScaleFactor(0.8)
                            .foregroundColor(on ? (rider ? Color(sd: 0xFFFFFF) : Color(sd: 0xFFFFFF)) : (rider ? Color(sd: 0xA4A9B4) : Color(sd: 0xFFFFFF, alpha: 0.42)))
                    }
                    .padding(.vertical, 4)
                    .frame(maxWidth: .infinity)
                    .background(rider && on ? RoundedRectangle(cornerRadius: 12).fill(Color(sd: 0xFFFFFF, alpha: 0.10)) : nil)
                }
                .buttonStyle(TapStyle())
            }
        }
        .padding(.horizontal, 6).padding(.top, 2).padding(.bottom, 4)
        .background(Color(sd: 0x141416).ignoresSafeArea(edges: .bottom))
        .overlay(Rectangle().fill(rider ? Color(sd: 0xFFFFFF, alpha: 0.12) : Color(sd: 0xFFFFFF, alpha: 0.07)).frame(height: 1), alignment: .top)
    }
}

/// Garde chaque onglet en vie (état et défilement conservés), comme le SDTabHost Android.
struct SDTabHost: View {
    let tabs: [SDTab]
    let rider: Bool
    let pages: [AnyView]
    @Binding var selected: Int
    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                ForEach(pages.indices, id: \.self) { i in
                    NavigationView { pages[i] }
                        .navigationViewStyle(StackNavigationViewStyle())
                        .opacity(i == selected ? 1 : 0)
                        .allowsHitTesting(i == selected)
                }
            }
            SDTabBar(tabs: tabs, selected: $selected, rider: rider)
        }
    }
}

// MARK: - Menu chauffeur

struct WebDriverMenuView: View {
    @EnvironmentObject var session: Session
    var onInbox: () -> Void = {}
    @State private var vehicle: JSON = [:]
    @State private var confirmSignOut = false
    @State private var fleetRole = ""
    @State private var push: String?
    @State private var taps = 0
    @State private var lastTap = Date.distantPast
    @State private var logsOpen = false

    var body: some View {
        WebScreen(links: AnyView(Group {
            NavigationLink(destination: RatingsView(), tag: "ratings", selection: $push) { EmptyView() }
            NavigationLink(destination: GoldView(), tag: "gold", selection: $push) { EmptyView() }
            NavigationLink(destination: DocumentsView(), tag: "docs", selection: $push) { EmptyView() }
            NavigationLink(destination: FleetMemberView(), tag: "fleet", selection: $push) { EmptyView() }
            NavigationLink(destination: WalletView(), tag: "wallet", selection: $push) { EmptyView() }
            NavigationLink(destination: DriverPrefsView(), tag: "prefs", selection: $push) { EmptyView() }
            NavigationLink(destination: DriverSupportView(), tag: "support", selection: $push) { EmptyView() }
            NavigationLink(destination: SafetyView(), tag: "safety", selection: $push) { EmptyView() }
        })) {
            Button { push = "ratings" } label: {
                HStack(spacing: 14) {
                    WebAvatar(name: session.name, url: session.user.s("avatar"))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(session.name.isEmpty ? "Chauffeur StrasDrive" : session.name).font(.system(size: 18, weight: .bold)).foregroundColor(.white).lineLimit(1)
                        Text(vehicle.s("plate").isEmpty ? "Véhicule en cours" : "\(vehicle.s("make")) \(vehicle.s("model")) · \(vehicle.s("plate"))")
                            .font(.system(size: 13)).foregroundColor(WebTheme.grey).lineLimit(1)
                    }
                    Spacer()
                    HStack(spacing: 6) {
                        Image(systemName: "star.fill").font(.system(size: 12))
                        Text(String(format: "%.2f", session.user.o("rating").d("average", 5)).replacingOccurrences(of: ".", with: ",")).font(.system(size: 13, weight: .bold))
                    }
                    .foregroundColor(WebTheme.accent)
                    .padding(.horizontal, 12).padding(.vertical, 6)
                    .background(Capsule().fill(Color(sd: 0xFFFFFF, alpha: 0.12)))
                }
                .padding(16).frame(minHeight: 94)
                .background(Color(sd: 0x141416, alpha: 0.7))
                .clipShape(RoundedRectangle(cornerRadius: 20))
                .overlay(RoundedRectangle(cornerRadius: 20).stroke(WebTheme.cardLine, lineWidth: 1))
            }.buttonStyle(TapStyle())

            WebButton(title: "Passer en mode Passager", icon: "arrow.left.arrow.right") { session.setDriverMode(false) }
            // 5 appuis rapides : journal de l'app (comme avant).
            Text("ESPACE DE CONDUITE").font(.system(size: 13, weight: .semibold)).tracking(1.3).foregroundColor(.white).padding(.top, 10)
                .onTapGesture {
                    let now = Date()
                    taps = now.timeIntervalSince(lastTap) < 1.2 ? taps + 1 : 1
                    lastTap = now
                    if taps >= 5 { taps = 0; logsOpen = true }
                }
                .sheet(isPresented: $logsOpen) { AppLogView() }
            VStack(spacing: 10) {
                if fleetRole == "invited" { MenuCard("envelope.badge", "Vous avez reçu une invitation de flotte", "Appuyez pour rejoindre ou refuser", highlighted: true) { push = "fleet" } }
                MenuCard("crown", "StrasDrive Gold", "Gérer mon abonnement") { push = "gold" }
                MenuCard("creditcard", "Portefeuille & Virements", "Solde et retraits automatiques") { push = "wallet" }
                MenuCard("slider.horizontal.3", "Préférences de course", "Espèces, note min, GPS") { push = "prefs" }
                MenuCard("car", "Véhicule & Documents", "Agrément et assurance") { push = "docs" }
                if fleetRole == "driver" { MenuCard("person.2", "Gérer la flotte", "Véhicules, documents et gérant") { push = "fleet" } }
                MenuCard("questionmark.circle", "Assistance StrasDrive", "Questions fréquentes et messages") { push = "support" }
                MenuCard("checkmark.shield", "Sécurité & Charte", "Urgences, conseils et règles VTC") { push = "safety" }
            }
            // L’administration n’est accessible que depuis un navigateur (jamais dans l’appli).
            HStack {
                Spacer()
                Button { confirmSignOut = true } label: {
                    HStack(spacing: 10) {
                        Image(systemName: "rectangle.portrait.and.arrow.right").font(.system(size: 15))
                        Text("Se déconnecter").font(.system(size: 15, weight: .medium))
                    }
                    .foregroundColor(Color(sd: 0xFF5C5C))
                    .padding(.horizontal, 36).padding(.vertical, 14)
                    .background(Capsule().fill(Color(sd: 0xFF5C5C, alpha: 0.10)))
                    .overlay(Capsule().stroke(Color(sd: 0xFF5C5C, alpha: 0.35), lineWidth: 1))
                }.buttonStyle(TapStyle())
                Spacer()
            }.padding(.top, 18)
        }
        .task {
            if let res = try? await NativeAPI.shared.call("GET", "/drivers/me") { vehicle = res.o("driver").o("vehicle") }
        }
        .alert(isPresented: $confirmSignOut) {
            Alert(title: Text("Se déconnecter ?"), primaryButton: .destructive(Text("Se déconnecter")) { session.signOut() }, secondaryButton: .cancel(Text("Annuler")))
        }
        // Le bouton flotte n'existe que pour un chauffeur invité ou déjà membre ; relu à chaque retour sur le menu.
        .task(id: push) {
            guard push == nil else { return }
            while !Task.isCancelled {
                if let f = try? await FleetAPI.fleet("view") { fleetRole = f.s("role") }
                try? await Task.sleep(nanoseconds: 20_000_000_000)
            }
        }
    }
}

/// Une option par ligne : icône, titre, explication (menus chauffeur et client).
struct MenuCard: View {
    let icon: String, title: String, subtitle: String, highlighted: Bool, danger: Bool
    let action: () -> Void
    init(_ icon: String, _ title: String, _ subtitle: String, highlighted: Bool = false, danger: Bool = false, _ action: @escaping () -> Void) {
        self.icon = icon; self.title = title; self.subtitle = subtitle; self.highlighted = highlighted; self.danger = danger; self.action = action
    }
    var body: some View {
        Button(action: action) {
            HStack(spacing: 14) {
                Image(systemName: icon).font(.system(size: 17)).foregroundColor(highlighted ? .black : .white)
                    .frame(width: 40, height: 40)
                    .background(RoundedRectangle(cornerRadius: 12).fill(highlighted ? Color.white : Color.white.opacity(0.11)))
                VStack(alignment: .leading, spacing: 3) {
                    Text(title).font(.system(size: 16, weight: .semibold)).foregroundColor(.white).multilineTextAlignment(.leading)
                    Text(subtitle).font(.system(size: 13, weight: danger ? .semibold : .regular)).foregroundColor(danger ? Theme.danger : WebTheme.grey).multilineTextAlignment(.leading)
                }
                Spacer(minLength: 8)
                Image(systemName: "chevron.right").font(.system(size: 14, weight: .semibold)).foregroundColor(highlighted ? .white : WebTheme.grey)
            }
            .padding(.horizontal, 14).padding(.vertical, 12).frame(minHeight: 66)
            .background(WebTheme.card)
            .clipShape(RoundedRectangle(cornerRadius: 18))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(highlighted ? Color.white.opacity(0.6) : WebTheme.cardLine, lineWidth: 1))
            .contentShape(Rectangle())
        }.buttonStyle(TapStyle())
    }
}

// MARK: - Revenus

struct WebEarningsView: View {
    @State private var day = WebEarningsView.parisDay()
    @State private var selectedDay = WebEarningsView.parisDay()
    @State private var data: JSON?
    @State private var error = ""
    @State private var push: String?

    static func parisDay(_ offset: Int = 0, from: String? = nil) -> String {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Europe/Paris")!
        let f = DateFormatter(); f.calendar = cal; f.timeZone = cal.timeZone; f.dateFormat = "yyyy-MM-dd"
        let base = from.flatMap { f.date(from: $0) } ?? Date()
        return f.string(from: cal.date(byAdding: .day, value: offset, to: base) ?? base)
    }
    static func label(_ day: String) -> String {
        let f = DateFormatter(); f.timeZone = TimeZone(identifier: "Europe/Paris"); f.dateFormat = "yyyy-MM-dd"
        guard let d = f.date(from: day) else { return day }
        return webFormat(d.addingTimeInterval(12 * 3600), "d MMM")
    }
    static func work(_ seconds: Double) -> String { let m = Int(max(0, seconds) / 60); return "\(m / 60) h \(String(format: "%02d", m % 60))" }

    var body: some View {
        WebScreen(links: AnyView(Group {
            NavigationLink(destination: WalletView(), tag: "wallet", selection: $push) { EmptyView() }
            NavigationLink(destination: RatingsView(), tag: "ratings", selection: $push) { EmptyView() }
        })) {
            WebTitle(text: "Revenus")
            if let d = data {
                content(d)
            } else if !error.isEmpty {
                ErrorText(message: error)
                WebButton(title: "Réessayer", full: false) { Task { await load() } }
            } else { ProgressView().frame(maxWidth: .infinity) }
        }
        .task(id: day) { await load() }
    }

    private func load() async {
        do { data = try await NativeAPI.shared.call("GET", "/drivers/me/earnings?day=\(day)"); error = "" }
        catch { self.error = error.localizedDescription }
    }

    @ViewBuilder private func content(_ d: JSON) -> some View {
        let week = d.o("week")
        let byDay = week.a("byDay")
        let selected = byDay.first(where: { $0.s("_id") == selectedDay })
        let faint = Color(sd: 0xFFFFFF, alpha: 0.62)
        HStack {
            circle("chevron.left") { day = WebEarningsView.parisDay(-7, from: day); selectedDay = day }
            Spacer()
            Text("\(WebEarningsView.label(week.s("start"))) – \(week.s("end").isEmpty ? "" : WebEarningsView.label(WebEarningsView.parisDay(-1, from: week.s("end"))))")
                .font(.system(size: 15, weight: .semibold)).foregroundColor(Color(sd: 0xFFFFFF))
            Spacer()
            circle("chevron.right") { day = WebEarningsView.parisDay(7, from: day); selectedDay = day }
                .opacity(week.s("end") <= WebEarningsView.parisDay() ? 1 : 0.35)
                .disabled(week.s("end") > WebEarningsView.parisDay())
        }
        .padding(.horizontal, 7).frame(height: 52)
        .background(Capsule().fill(WebTheme.stone))
        .overlay(Capsule().stroke(Color(sd: 0xFFFFFF, alpha: 0.07), lineWidth: 1))

        VStack(alignment: .leading, spacing: 4) {
            Text((selected.map { WebEarningsView.label($0.s("_id")) } ?? "Cette semaine").uppercased()).font(.system(size: 12, weight: .semibold)).tracking(1).foregroundColor(faint)
            Text(euro(selected?.d("earnings") ?? week.d("total"))).font(.system(size: 39, weight: .bold)).tracking(-1).foregroundColor(Color(sd: 0xFFFFFF))
            let maxE = max(1, byDay.map { $0.d("earnings") }.max() ?? 1)
            HStack(alignment: .bottom) {
                ForEach(Array(byDay.enumerated()), id: \.offset) { i, row in
                    let on = row.s("_id") == selectedDay
                    Button { day = row.s("_id"); selectedDay = row.s("_id") } label: {
                        VStack(spacing: 4) {
                            Spacer(minLength: 0)
                            if row.d("earnings") > 0 {
                                RoundedRectangle(cornerRadius: 3).fill(Color(sd: 0xFFFFFF, alpha: on ? 1 : 0.5)).frame(width: 6, height: 24 * CGFloat(max(0.03, row.d("earnings") / maxE)))
                            }
                            Text(["L", "M", "M", "J", "V", "S", "D"][min(i, 6)])
                                .font(.system(size: 12, weight: on ? .heavy : .medium))
                                .foregroundColor(on ? Color(sd: 0xFFFFFF) : faint)
                                .frame(width: 30, height: 30)
                                .background(Circle().fill(on ? Color(sd: 0xFFFFFF, alpha: 0.15) : Color.clear))
                                .overlay(Circle().stroke(on ? Color(sd: 0xFFFFFF) : Color.clear, lineWidth: 1))
                        }.frame(maxWidth: .infinity)
                    }.buttonStyle(TapStyle())
                }
            }.frame(height: 64).padding(.top, 14)
        }
        .padding(.horizontal, 21).padding(.vertical, 22)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(LinearGradient(colors: [Color(sd: 0x2F2F33), WebTheme.stone], startPoint: .topLeading, endPoint: .bottomTrailing))
        .clipShape(RoundedRectangle(cornerRadius: 24))
        .overlay(RoundedRectangle(cornerRadius: 24).stroke(WebTheme.cardLine, lineWidth: 1))

        HStack(spacing: 10) {
            stat("Temps de connexion", WebEarningsView.work(selected?.d("onlineSeconds") ?? week.d("onlineSeconds")))
            stat("Courses", "\(selected?.i("trips") ?? week.i("trips"))")
            Button { push = "ratings" } label: { stat("Note chauffeur", String(format: "%.2f", d.o("stats").d("averageRating", 5))) }.buttonStyle(TapStyle())
        }

        let comps = d.a("cancellationCompensations")
        if !comps.isEmpty {
            Text("Dédommagements d’annulation").font(.system(size: 15, weight: .semibold)).foregroundColor(.white)
            ForEach(Array(comps.enumerated()), id: \.offset) { _, c in
                HStack {
                    Text("\(c.s("reason") == "no_show" ? "Absence du passager" : "Annulation du passager") · \(c.s("status") == "succeeded" ? "Crédité" : "En cours de vérification")").font(.system(size: 13.5)).foregroundColor(.white)
                    Spacer()
                    Text(euro(c.d("driver_cents") / 100)).font(.system(size: 13.5, weight: .bold)).foregroundColor(.white)
                }
            }
        }
        let rides = d.a("recentRides")
        if rides.isEmpty { Text("Aucune course terminée le \(WebEarningsView.label(day)).").foregroundColor(Theme.muted).font(.system(size: 14)) }
        ForEach(Array(rides.enumerated()), id: \.offset) { _, r in
            WebCard {
                HStack {
                    Text(webFormatIso(r.s("completedAt"), "d MMM, HH:mm")).font(.system(size: 12)).foregroundColor(Theme.muted)
                    Spacer()
                    WebDotBadge(text: "Terminée", color: Color(sd: 0x3FBF87))
                }
                HStack(spacing: 8) {
                    Image(systemName: "circle").font(.system(size: 10)).foregroundColor(WebTheme.accent)
                    Text("Prise en charge à \(r.o("pickup").s("city", r.o("pickup").s("address", "Départ")))").font(.system(size: 13.6)).foregroundColor(.white)
                }.padding(.top, 12)
                HStack(spacing: 8) {
                    Image(systemName: "mappin.circle").font(.system(size: 11)).foregroundColor(WebTheme.accent)
                    Text("Dépose à \(r.o("dropoff").s("city", r.o("dropoff").s("address", "Destination")))").font(.system(size: 13.6)).foregroundColor(.white)
                }.padding(.top, 4)
                Rectangle().fill(Color.white.opacity(0.08)).frame(height: 1).padding(.top, 12)
                HStack {
                    Text("Vous avez gagné").font(.system(size: 12)).foregroundColor(Theme.muted)
                    Spacer()
                    Text("+\(euro(r.o("fare").d("driverEarnings")))").font(.system(size: 13.6, weight: .bold)).foregroundColor(Color(sd: 0x3FBF87))
                }.padding(.top, 10)
            }
        }
        Button { push = "wallet" } label: {
            HStack {
                Text("Solde").font(.system(size: 16, weight: .medium)).foregroundColor(.white)
                Spacer()
                let bal = d.o("wallet").d("balance")
                Text(euro(bal)).font(.system(size: 16, weight: .bold)).foregroundColor(bal < 0 ? WebTheme.accent : .white)
                Image(systemName: "chevron.right").foregroundColor(WebTheme.grey).padding(.leading, 12)
            }
            .padding(18).background(WebTheme.stone).clipShape(RoundedRectangle(cornerRadius: 20))
            .overlay(RoundedRectangle(cornerRadius: 20).stroke(WebTheme.cardLine, lineWidth: 1))
        }.buttonStyle(TapStyle())
        Button { push = "wallet" } label: {
            HStack(spacing: 10) {
                Image(systemName: "play.fill").font(.system(size: 11)).foregroundColor(.white)
                Text("Versements et retraits").font(.system(size: 16, weight: .bold)).foregroundColor(.white)
                Spacer()
            }
            .padding(18).background(WebTheme.stone).clipShape(RoundedRectangle(cornerRadius: 20))
            .overlay(RoundedRectangle(cornerRadius: 20).stroke(WebTheme.cardLine, lineWidth: 1))
        }.buttonStyle(TapStyle())
    }

    private func circle(_ icon: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 16, weight: .semibold)).foregroundColor(Color(sd: 0xFFFFFF))
                .frame(width: 38, height: 38).background(Circle().fill(Color(sd: 0x242428)))
        }.buttonStyle(TapStyle())
    }

    private func stat(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading) {
            Text(value).font(.system(size: 20, weight: .bold)).foregroundColor(Color(sd: 0xFFFFFF))
            Spacer()
            Text(label).font(.system(size: 12)).foregroundColor(Color(sd: 0xFFFFFF, alpha: 0.62))
        }
        .padding(14).frame(maxWidth: .infinity, minHeight: 114, alignment: .leading)
        .background(WebTheme.stone).clipShape(RoundedRectangle(cornerRadius: 20))
        .overlay(RoundedRectangle(cornerRadius: 20).stroke(WebTheme.cardLine, lineWidth: 1))
    }
}

struct WebDotBadge: View {
    let text: String
    let color: Color
    var body: some View {
        HStack(spacing: 6) {
            Circle().fill(color).frame(width: 6, height: 6)
            Text(text).font(.system(size: 12, weight: .semibold)).foregroundColor(color).lineLimit(1)
        }
        .padding(.horizontal, 10).padding(.vertical, 3)
        .background(Capsule().fill(color.opacity(0.15)))
        .overlay(Capsule().stroke(color.opacity(0.3), lineWidth: 1))
    }
}

// MARK: - Inbox chauffeur

struct WebInboxView: View {
    @EnvironmentObject var session: Session
    @State private var threads: [JSON]?
    @State private var page = 1
    @State private var hasMore = false
    @State private var error = ""
    @State private var warnings = 0
    @State private var read: [String: String] = [:]
    @State private var selected: JSON?
    @State private var compose = false
    @State private var warningOpen = false
    @State private var deleteTarget: JSON?
    @State private var tick = 0

    private var readKey: String { "sd-inbox-read:\(session.user.s("id", "account"))" }

    var body: some View {
        WebScreen {
            HStack {
                WebTitle(text: "Inbox")
                Spacer()
                WebSquareIcon(icon: "plus") { selected = nil; compose = true }
            }
            Text("Administration").font(.system(size: 13.6, weight: .semibold)).foregroundColor(WebTheme.accent)
                .padding(.horizontal, 16).padding(.vertical, 8)
                .background(Capsule().fill(Color(sd: 0xFFFFFF, alpha: 0.12)))
                .overlay(Capsule().stroke(Color(sd: 0xFFFFFF, alpha: 0.35), lineWidth: 1))
            if warnings > 0 {
                Button { warningOpen = true } label: {
                    HStack(spacing: 14) {
                        Image(systemName: "checkmark.shield").font(.system(size: 19)).foregroundColor(Theme.warning)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(warnings) avertissement\(warnings > 1 ? "s" : "") actif\(warnings > 1 ? "s" : "")").font(.system(size: 15, weight: .bold)).foregroundColor(Theme.warning)
                            Text("Appuyez pour voir les informations").font(.system(size: 13)).foregroundColor(Theme.muted)
                        }
                        Spacer()
                        Image(systemName: "chevron.right").foregroundColor(Theme.warning)
                    }
                    .padding(16).background(Color(sd: 0x1A1A1D)).clipShape(RoundedRectangle(cornerRadius: 18))
                    .overlay(RoundedRectangle(cornerRadius: 18).stroke(Theme.warning.opacity(0.45), lineWidth: 1))
                }.buttonStyle(TapStyle())
            }
            if !error.isEmpty { ErrorText(message: error); WebButton(title: "Réessayer", full: false) { tick += 1 } }
            if threads == nil && error.isEmpty { ProgressView().frame(maxWidth: .infinity) }
            if let list = threads, list.isEmpty, warnings == 0 {
                VStack(spacing: 12) {
                    Image(systemName: "bubble.left.and.bubble.right").font(.system(size: 34)).foregroundColor(WebTheme.grey)
                    Text("Aucun message dans cette section.").font(.system(size: 14)).foregroundColor(WebTheme.grey)
                    Button { compose = true } label: {
                        Text("Écrire à l'administration").font(.system(size: 14, weight: .semibold)).foregroundColor(WebTheme.page)
                            .padding(.horizontal, 18).padding(.vertical, 10).background(Capsule().fill(WebTheme.accent))
                    }.buttonStyle(TapStyle())
                }.frame(maxWidth: .infinity).padding(.top, 40)
            }
            ForEach(Array((threads ?? []).enumerated()), id: \.offset) { _, t in
                card(t)
                    .contextMenu {
                        Button(role: .destructive) { deleteTarget = t } label: { Label("Supprimer", systemImage: "trash") }
                    }
            }
            if hasMore { WebButton(title: "Charger les échanges plus anciens") { page += 1 } }
        }
        .task(id: "\(page)-\(tick)") {
            read = (UserDefaults.standard.dictionary(forKey: readKey) as? [String: String]) ?? [:]
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(nanoseconds: 15_000_000_000)
            }
        }
        .sheet(isPresented: Binding(get: { compose || selected != nil }, set: { if !$0 { compose = false; selected = nil } })) {
            WebConversationView(thread: compose ? nil : selected) { thread in
                if let thread = thread {
                    threads = [thread] + (threads ?? []).filter { $0.s("id") != thread.s("id") }
                    markRead(thread)
                }
                compose = false; selected = nil; tick += 1
            }
        }
        .alert(isPresented: Binding(get: { deleteTarget != nil || warningOpen }, set: { if !$0 { deleteTarget = nil; warningOpen = false } })) {
            if warningOpen {
                return Alert(title: Text("Avertissements"), message: Text("Un avertissement peut être attribué après vérification d’un signalement par l’administration. Les signalements très légers ne comptent pas comme avertissement.\n\nSelon les faits, un avertissement peut compter pendant 14 jours, pendant 30 jours ou sans expiration automatique. Le nombre affiché comprend uniquement les avertissements actifs.\n\nÀ trois avertissements actifs, votre compte chauffeur est suspendu définitivement. Des faits extrêmement graves peuvent entraîner une suspension immédiate après vérification par l’administration.\n\nLa suspension concerne votre activité chauffeur. Pour toute question ou si vous pensez qu’une erreur a été commise, contactez l’assistance."), dismissButton: .default(Text("Fermer")))
            }
            let target = deleteTarget ?? [:]
            return Alert(
                title: Text("Supprimer cette conversation ?"),
                message: Text("Êtes-vous sûr de vouloir retirer cette conversation de votre Inbox ? L’administration conserve sa copie. Une nouvelle réponse fera réapparaître la conversation."),
                primaryButton: .destructive(Text("Supprimer")) {
                    Task {
                        do {
                            _ = try await NativeAPI.shared.call("DELETE", "/drivers/me/inbox/support", body: ["id": target.s("id"), "expectedUpdatedAt": target.s("updatedAt")])
                            threads = threads?.filter { $0.s("id") != target.s("id") }
                        } catch { self.error = error.localizedDescription }
                    }
                },
                secondaryButton: .cancel(Text("Annuler")))
        }
    }

    private func load() async {
        do {
            let res = try await NativeAPI.shared.call("GET", "/drivers/me/inbox?page=\(page)")
            var merged: [String: JSON] = [:]
            if page > 1 { for t in threads ?? [] { merged[t.s("id")] = t } }
            for t in res.a("threads") { merged[t.s("id")] = t }
            threads = merged.values.sorted { (webParseIso($0.s("updatedAt")) ?? .distantPast) > (webParseIso($1.s("updatedAt")) ?? .distantPast) }
            hasMore = res.b("hasMore"); error = ""
        } catch { self.error = error.localizedDescription }
        if let me = try? await NativeAPI.shared.call("GET", "/drivers/me") { warnings = me.o("driver").i("activeWarningsCount") }
    }

    private func markRead(_ t: JSON) {
        read["support:\(t.s("id"))"] = t.s("updatedAt")
        UserDefaults.standard.set(read, forKey: readKey)
    }

    private func card(_ t: JSON) -> some View {
        let unread = read["support:\(t.s("id"))"] != t.s("updatedAt")
        let msgs = t.a("messages")
        return Button { markRead(t); selected = t } label: {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 10) {
                    HStack(spacing: 5) {
                        Image(systemName: "checkmark.shield").font(.system(size: 12))
                        Text("Administration").font(.system(size: 12, weight: .semibold))
                    }
                    .foregroundColor(WebTheme.accent).padding(.horizontal, 9).padding(.vertical, 4)
                    .background(RoundedRectangle(cornerRadius: 6).fill(Color(sd: 0xFFFFFF, alpha: 0.15)))
                    if unread { Circle().fill(WebTheme.accent).frame(width: 8, height: 8) }
                    Spacer()
                    Text(webFormatIso(t.s("updatedAt"), "d MMM, HH:mm")).font(.system(size: 11.5)).foregroundColor(WebTheme.grey)
                }
                Text(t.s("subject")).font(.system(size: 15, weight: .bold)).foregroundColor(.white).lineLimit(1).padding(.top, 12)
                Text(msgs.last?.s("text").isEmpty == false ? msgs.last!.s("text") : "Nouvelle discussion ouverte").font(.system(size: 13.5)).foregroundColor(Color(sd: 0xA4A9B4)).lineLimit(1).padding(.top, 6)
                Rectangle().fill(Color.white.opacity(0.08)).frame(height: 1).padding(.top, 12)
                HStack {
                    let n = max(1, msgs.count)
                    Text("\(n) message\(n > 1 ? "s" : "")").font(.system(size: 11.5)).foregroundColor(WebTheme.grey)
                    Spacer()
                    Image(systemName: "chevron.right").font(.system(size: 13)).foregroundColor(WebTheme.grey)
                }.padding(.top, 10)
            }
            .padding(.horizontal, 17).padding(.vertical, 16)
            .background(unread ? Color(sd: 0x1A1A1D) : WebTheme.stone)
            .clipShape(RoundedRectangle(cornerRadius: 24))
            .overlay(RoundedRectangle(cornerRadius: 24).stroke(unread ? Color(sd: 0xFFFFFF, alpha: 0.35) : WebTheme.cardLine, lineWidth: 1))
        }.buttonStyle(TapStyle())
    }
}

struct WebConversationView: View {
    let thread: JSON?
    let onSent: (JSON?) -> Void
    @Environment(\.presentationMode) private var presentation
    @State private var text = ""
    @State private var category = ""
    @State private var other = ""
    @State private var sending = false
    @State private var error = ""
    private let subjects = ["Course et prise en charge", "Annulation de course", "Paiement d’une course", "Portefeuille et virement",
                            "Documents professionnels", "Véhicule et gamme", "Comportement d’un passager", "Objet oublié",
                            "Problème de GPS ou d’application", "Compte et accès"]
    private var compose: Bool { thread == nil }
    private var subject: String { category == "other" ? other.trimmingCharacters(in: .whitespaces) : category }

    var body: some View {
        NavigationView {
            ZStack {
                WebTheme.page.ignoresSafeArea()
                VStack(spacing: 0) {
                    if compose {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Objet de la demande").font(.system(size: 13, weight: .semibold)).foregroundColor(.white)
                            WebSelect(options: [("", "Choisissez un objet")] + subjects.map { ($0, $0) } + [("other", "Autre")], value: $category)
                            if category == "other" { Field(title: "Précisez l’objet de votre demande…", text: $other) }
                        }.padding(16)
                        Spacer()
                    } else {
                        ScrollViewReader { proxy in
                            ScrollView {
                                VStack(spacing: 10) {
                                    ForEach(Array((thread?.a("messages") ?? []).enumerated()), id: \.offset) { i, m in
                                        let mine = m.s("from") == "driver"
                                        HStack {
                                            if mine { Spacer(minLength: 40) }
                                            VStack(alignment: .leading, spacing: 4) {
                                                HStack(spacing: 8) {
                                                    Text(m.s("from") == "admin" ? "StrasDrive Régulation" : (mine ? "Vous" : "Passager")).font(.system(size: 11.5, weight: .semibold)).foregroundColor(mine ? WebTheme.accent : WebTheme.grey)
                                                    Text(webFormatIso(m.s("createdAt"), "HH:mm")).font(.system(size: 11.5)).foregroundColor(WebTheme.grey)
                                                }
                                                Text(m.s("text")).font(.system(size: 14.5)).foregroundColor(.white)
                                            }
                                            .padding(12)
                                            .background(RoundedRectangle(cornerRadius: 16).fill(mine ? Color(sd: 0xFFFFFF, alpha: 0.16) : WebTheme.stone))
                                            .overlay(RoundedRectangle(cornerRadius: 16).stroke(mine ? Color(sd: 0xFFFFFF, alpha: 0.35) : Color.white.opacity(0.08), lineWidth: 1))
                                            if !mine { Spacer(minLength: 40) }
                                        }.id(i)
                                    }
                                }.padding(16)
                            }
                            .onAppear { proxy.scrollTo(max(0, (thread?.a("messages").count ?? 1) - 1), anchor: .bottom) }
                        }
                    }
                    ErrorText(message: error).padding(.horizontal, 16)
                    HStack(alignment: .bottom, spacing: 8) {
                        TextField("Écrivez votre message…", text: $text)
                            .foregroundColor(.white).padding(14).frame(minHeight: 52)
                            .background(RoundedRectangle(cornerRadius: 14).fill(WebTheme.stone))
                            .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.white.opacity(0.12), lineWidth: 1))
                        Button { send() } label: {
                            HStack(spacing: 6) {
                                Image(systemName: "paperplane.fill").font(.system(size: 14))
                                Text(sending ? "Envoi…" : "Envoyer").font(.system(size: 14.5, weight: .bold))
                            }
                            .foregroundColor(WebTheme.page).padding(.horizontal, 16).frame(height: 52)
                            .background(RoundedRectangle(cornerRadius: 14).fill(WebTheme.accent))
                        }
                        .buttonStyle(TapStyle())
                        .disabled(sending || text.trimmingCharacters(in: .whitespaces).isEmpty || (compose && subject.isEmpty))
                        .opacity(sending || text.trimmingCharacters(in: .whitespaces).isEmpty || (compose && subject.isEmpty) ? 0.5 : 1)
                    }.padding(16)
                }
            }
            .sheetBar(compose ? "Nouvel échange avec l'administration" : (thread?.s("subject") ?? "")) { presentation.wrappedValue.dismiss() }
        }
    }

    private func send() {
        sending = true; error = ""
        var body: JSON = ["text": text]
        if compose { body["subject"] = subject } else { body["id"] = thread?.s("id") ?? "" }
        Task {
            do {
                let res = try await NativeAPI.shared.call("POST", "/drivers/me/inbox/support", body: body)
                text = ""
                onSent(res.has("thread") ? res.o("thread") : nil)
            } catch { self.error = error.localizedDescription }
            sending = false
        }
    }
}

// MARK: - Réserv (réservations acceptées)

struct WebDriverReservationsView: View {
    @State private var items: [JSON] = []
    @State private var loading = true
    @State private var error = ""
    @State private var picked = ""
    @State private var cancelId: String?

    var body: some View {
        let sorted = items.sorted { (webParseIso($0.s("scheduled_at")) ?? .distantFuture) < (webParseIso($1.s("scheduled_at")) ?? .distantFuture) }
        let next = sorted.first { $0.s("id") == picked } ?? sorted.first
        let later = sorted.filter { $0.s("id") != next?.s("id") }
        return WebScreen {
            WebTitle(text: "Réservations")
            ErrorText(message: error)
            if loading { ProgressView().frame(maxWidth: .infinity) }
            if !loading && error.isEmpty && next == nil {
                RPHero(icon: "calendar", title: "Aucune réservation", text: "Vos courses acceptées à l’avance arrivent ici.") { EmptyView() }
            }
            if let next = next { big(next, first: next.s("id") == sorted.first?.s("id")) }
            if !later.isEmpty {
                RPTitle(text: "Ensuite", side: "\(later.count) course\(later.count > 1 ? "s" : "") · \(euro(later.reduce(0) { $0 + $1.d("estimated_price") }))")
                RPBox {
                    ForEach(Array(later.enumerated()), id: \.offset) { i, item in
                        if i > 0 { RPLine() }
                        small(item)
                    }
                }
            }
        }
        .task {
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(nanoseconds: 30_000_000_000)
            }
        }
        .alert(isPresented: Binding(get: { cancelId != nil }, set: { if !$0 { cancelId = nil } })) {
            let id = cancelId ?? ""
            return Alert(title: Text("Annuler cette réservation ?"), message: Text("Elle sera proposée à un autre chauffeur."),
                         primaryButton: .destructive(Text("Annuler la réservation")) {
                             Task {
                                 do { _ = try await NativeAPI.shared.call("POST", "/drivers/me/accepted-reservations/cancel", body: ["id": id]); items = items.filter { $0.s("id") != id } }
                                 catch { self.error = error.localizedDescription }
                             }
                         }, secondaryButton: .cancel(Text("Garder")))
        }
    }

    private func load() async {
        do {
            items = try await NativeAPI.shared.call("GET", "/drivers/me/accepted-reservations").a("reservations")
            NativePush.scheduleReminders(items)
            error = ""
        } catch { self.error = error.localizedDescription }
        loading = false
    }

    private func confirmChange(_ id: String) {
        Task {
            do {
                _ = try await NativeAPI.shared.call("POST", "/drivers/me/accepted-reservations/confirm-change", body: ["id": id])
                items = items.map { var it = $0; if it.s("id") == id { it["status"] = "confirmed" }; return it }
                error = ""
            } catch { self.error = error.localizedDescription }
        }
    }

    private func until(_ iso: String) -> String {
        let minutes = max(0, Int(((webParseIso(iso) ?? Date()).timeIntervalSinceNow / 60).rounded()))
        if minutes < 60 { return "Dans \(minutes) min" }
        if minutes < 1440 { return "Dans \(minutes / 60) h" + (minutes % 60 > 0 ? String(format: " %02d", minutes % 60) : "") }
        return "Dans \(minutes / 1440) jour" + (minutes >= 2880 ? "s" : "")
    }

    /// La prochaine course en grand : carte, heure, prix, trajet.
    private func big(_ item: JSON, first: Bool) -> some View {
        let changed = item.s("status") == "modified_pending"
        var offer: JSON = ["rideId": item.s("id") + item.o("pickup").s("lat"), "pickup": item.o("pickup"), "dropoff": item.o("dropoff")]
        if let line = item["routeGeometry"] { offer["routeGeometry"] = line }
        return VStack(alignment: .leading, spacing: 0) {
            ZStack(alignment: .topLeading) {
                if item.o("pickup").has("lat") { OfferMiniMap(offer: offer).allowsHitTesting(false).id(item.s("id")) } else { Theme.raised }
                HStack(spacing: 6) { Image(systemName: "clock").font(.system(size: 13, weight: .bold)); Text(until(item.s("scheduled_at"))).font(.system(size: 13.5, weight: .bold)) }
                    .foregroundColor(.black).padding(.horizontal, 13).padding(.vertical, 7).background(Capsule().fill(Color.white)).padding(12)
            }.frame(height: 150).clipped()
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    VStack(alignment: .leading, spacing: 0) {
                        Text((first ? "Prochaine · " : "") + webFormatIso(item.s("scheduled_at"), "EEEE d MMMM")).font(.system(size: 13)).foregroundColor(Theme.muted)
                        Text(webFormatIso(item.s("scheduled_at"), "HH:mm")).font(.system(size: 29, weight: .bold)).foregroundColor(.white)
                    }
                    Spacer()
                    if item.has("estimated_price") { Text(euro(item.d("estimated_price"))).font(.system(size: 21, weight: .bold)).foregroundColor(.white) }
                }
                HStack(spacing: 12) {
                    VStack(spacing: 3) {
                        Circle().fill(Color.white).frame(width: 8, height: 8)
                        Rectangle().fill(Color(sd: 0x3A3A40)).frame(width: 2, height: 14)
                        RoundedRectangle(cornerRadius: 2).fill(Color.white).frame(width: 8, height: 8)
                    }
                    VStack(alignment: .leading, spacing: 7) { Text(item.s("pickup_address")).lineLimit(1); Text(item.s("dropoff_address")).lineLimit(1) }.font(.system(size: 15)).foregroundColor(.white)
                    Spacer(minLength: 0)
                    Text(item.s("transport_number")).font(.system(size: 13)).foregroundColor(Theme.muted)
                }
                if changed { Text("Le client a changé l’heure ou l’adresse.").font(.system(size: 14, weight: .semibold)).foregroundColor(Theme.warning) }
                HStack(spacing: 10) {
                    if changed { RPButton(title: "Confirmer") { confirmChange(item.s("id")) } }
                    else { RPButton(title: "Itinéraire", icon: "location.north") { openRoute(item) } }
                    RPButton(title: changed ? "Refuser" : "Annuler", white: false) { cancelId = item.s("id") }.frame(width: 130)
                }
            }.padding(16)
        }
        .background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 20)).overlay(RoundedRectangle(cornerRadius: 20).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }

    private func small(_ item: JSON) -> some View {
        let changed = item.s("status") == "modified_pending"
        let place = item.s("dropoff_address").components(separatedBy: ",").first ?? ""
        return Button { withAnimation { picked = item.s("id") } } label: {
            HStack(spacing: 12) {
                RPDate(iso: item.s("scheduled_at"))
                RPText(title: webFormatIso(item.s("scheduled_at"), "HH:mm") + " · " + place, detail: changed ? "À confirmer" : "Acceptée", tint: changed ? Theme.warning : Theme.ok)
                if item.has("estimated_price") { Text(euro(item.d("estimated_price"))).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white) }
            }.padding(.vertical, 9).contentShape(Rectangle())
        }.buttonStyle(TapStyle())
    }

    /// L'app Plans du téléphone, jamais une page web.
    private func openRoute(_ item: JSON) {
        let p = item.o("pickup")
        if p.has("lat") {
            let target = MKMapItem(placemark: MKPlacemark(coordinate: CLLocationCoordinate2D(latitude: p.d("lat"), longitude: p.d("lng"))))
            target.name = item.s("pickup_address")
            target.openInMaps(launchOptions: [MKLaunchOptionsDirectionsModeKey: MKLaunchOptionsDirectionsModeDriving])
        } else if let q = item.s("pickup_address").addingPercentEncoding(withAllowedCharacters: .alphanumerics), let url = URL(string: "maps://?dirflg=d&daddr=\(q)") { UIApplication.shared.open(url) }
    }
}

// MARK: - Clients privés

struct WebPrivateClientsView: View {
    @State private var data: JSON?
    @State private var error = ""
    @State private var qrImage: UIImage?
    @State private var qrError = ""
    @State private var preview = false
    @State private var expanded: String?
    @State private var busy: String?
    @State private var confirm: (JSON, String)?
    @State private var tick = 0

    private var goldActive: Bool { data?.o("gold").b("active") == true && error.isEmpty }

    var body: some View {
        WebScreen {
            WebTitle(text: "Clients")
            if error.isEmpty {
                if let clients = data.map({ $0.a("clients") }) {
                    people(clients)
                    if clients.isEmpty {
                        RPHero(icon: "person.2", title: "Aucun client pour le moment", text: goldActive ? "Faites scanner votre QR code : le client vous retrouve en favori." : "Vos clients favoris arrivent ici.") { EmptyView() }
                    }
                    let activity = data?.a("activity") ?? []
                    feed("Aujourd’hui", activity.filter { $0.b("today") })
                    feed("Cette semaine", activity.filter { !$0.b("today") })
                    if activity.isEmpty && !clients.isEmpty { Text("Rien de nouveau cette semaine.").font(.system(size: 14)).foregroundColor(Theme.muted) }
                } else { ProgressView().frame(maxWidth: .infinity) }
            } else {
                ErrorText(message: error)
                WebButton(title: "Réessayer", full: false) { tick += 1 }
            }
            if !qrError.isEmpty { ErrorText(message: qrError) }
            if error.isEmpty && data?.has("gold") == true && !goldActive {
                Text("Le QR code pour inviter vos clients est disponible avec StrasDrive Gold.").font(.system(size: 14)).foregroundColor(Theme.muted)
            }
        }
        .sheet(isPresented: Binding(get: { expanded != nil }, set: { if !$0 { expanded = nil } })) { card }
        .task(id: tick) {
            while !Task.isCancelled {
                do { data = try await NativeAPI.shared.call("GET", "/drivers/me/private-clients"); error = "" } catch { self.error = error.localizedDescription }
                if goldActive && qrImage == nil { await loadQr() }
                try? await Task.sleep(nanoseconds: 15_000_000_000)
            }
        }
        .fullScreenCover(isPresented: $preview) {
            ZStack {
                Color.black.opacity(0.92).ignoresSafeArea()
                if let img = qrImage {
                    Image(uiImage: img).interpolation(.none).resizable().scaledToFit()
                        .padding(24).background(Color.white).clipShape(RoundedRectangle(cornerRadius: 16)).padding(24)
                }
            }
            .onTapGesture { preview = false }
            .overlay(CloseX { preview = false }.padding(16), alignment: .topTrailing)
            .onAppear {
                let before = UIScreen.main.brightness
                UIScreen.main.brightness = 1
                DispatchQueue.main.asyncAfter(deadline: .now() + 5) { preview = false; UIScreen.main.brightness = before }
            }
        }
        .alert(isPresented: Binding(get: { confirm != nil }, set: { if !$0 { confirm = nil } })) {
            let (c, action) = confirm ?? ([:], "")
            let label = action == "remove" ? "retirer de vos clients privés" : (c.b("blocked") ? "débloquer" : "bloquer")
            return Alert(title: Text("Voulez-vous \(label) \(c.s("name", "ce client")) ?"), primaryButton: .default(Text("Confirmer")) {
                busy = c.s("id")
                Task {
                    do {
                        let path = "/drivers/me/private-clients/\(c.s("id").addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? c.s("id"))"
                        if action == "remove" { _ = try await NativeAPI.shared.call("DELETE", path) }
                        else { _ = try await NativeAPI.shared.call("POST", path, body: ["blocked": !c.b("blocked")]) }
                        data = try await NativeAPI.shared.call("GET", "/drivers/me/private-clients")
                    } catch { self.error = error.localizedDescription }
                    busy = nil
                }
            }, secondaryButton: .cancel(Text("Annuler")))
        }
    }

    private func loadQr() async {
        do {
            let res = try await NativeAPI.shared.call("POST", "/drivers/me/private-clients/qr", body: [:])
            guard !res.s("token").isEmpty else { throw NativeError(message: res.s("error", "Impossible de charger le QR code.")) }
            qrImage = WebPrivateClientsView.qr("https://strasdrive.fr/join#invite=\(res.s("token"))")
            qrError = ""
        } catch { qrError = error.localizedDescription }
    }

    static func qr(_ text: String) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let out = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 12, y: 12)),
              let cg = CIContext().createCGImage(out, from: out.extent) else { return nil }
        return UIImage(cgImage: cg)
    }

    /// Ronds des clients ; « Inviter » montre le QR code.
    private func people(_ clients: [JSON]) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(alignment: .top, spacing: 13) {
                if goldActive {
                    Button { preview = true } label: {
                        VStack(spacing: 6) {
                            Image(systemName: "qrcode").font(.system(size: 21)).foregroundColor(.white).frame(width: 62, height: 62)
                                .background(Circle().fill(Theme.raised)).overlay(Circle().strokeBorder(Color(sd: 0x6F737C), style: StrokeStyle(lineWidth: 2, dash: [5, 4])))
                            Text("Inviter").font(.system(size: 12)).foregroundColor(.white)
                        }
                    }.buttonStyle(TapStyle()).disabled(qrImage == nil).opacity(qrImage == nil ? 0.5 : 1)
                }
                ForEach(Array(clients.enumerated()), id: \.offset) { _, c in
                    Button { expanded = c.s("id") } label: {
                        VStack(spacing: 6) {
                            WebAvatar(name: c.s("name"), url: c.s("avatar"), size: 52).padding(5).overlay(Circle().strokeBorder(c.b("blocked") ? Color(sd: 0x3A3A40) : Color.white, lineWidth: 2))
                            Text(c.s("name", "Client").components(separatedBy: " ").first ?? "").font(.system(size: 12)).foregroundColor(.white).lineLimit(1)
                        }.frame(width: 62).opacity(c.b("blocked") ? 0.5 : 1)
                    }.buttonStyle(TapStyle())
                }
            }.padding(.vertical, 2)
        }
    }

    @ViewBuilder private func feed(_ title: String, _ items: [JSON]) -> some View {
        if !items.isEmpty {
            RPTitle(text: title)
            RPBox {
                ForEach(Array(items.enumerated()), id: \.offset) { i, item in
                    if i > 0 { RPLine() }
                    Button { expanded = item.s("clientId") } label: {
                        HStack(spacing: 12) {
                            WebAvatar(name: item.s("name"), url: item.s("avatar"), size: 44).overlay(
                                Image(systemName: ["favorite": "heart.fill", "booking": "calendar"][item.s("kind")] ?? "car.fill").font(.system(size: 10, weight: .bold)).foregroundColor(.black)
                                    .frame(width: 21, height: 21).background(Circle().fill(Color.white)).offset(x: 4, y: 3), alignment: .bottomTrailing)
                            RPText(title: item.s("name") + " " + item.s("title"), detail: item.s("detail"))
                            Text(item.s("when")).font(.system(size: 13)).foregroundColor(Theme.muted)
                        }.padding(.vertical, 10).contentShape(Rectangle())
                    }.buttonStyle(TapStyle())
                }
            }
        }
    }

    /// Fiche d'un client : courses ensemble, dernière course, bloquer, retirer.
    private var card: some View {
        let c = data?.a("clients").first { $0.s("id") == expanded } ?? [:]
        let last = webFormatIso(c.s("lastRideAt"), "d MMM")
        return ZStack {
            Theme.card.ignoresSafeArea()
            VStack(spacing: 14) {
                HStack { Spacer(); CloseX { expanded = nil } }
                WebAvatar(name: c.s("name"), url: c.s("avatar"), size: 84)
                Text(c.s("name", "Client")).font(.system(size: 22, weight: .bold)).foregroundColor(.white)
                Text("Client depuis le \(webFormatIso(c.s("since"), "d MMMM yyyy"))" + (c.b("blocked") ? " · Bloqué" : "")).font(.system(size: 14)).foregroundColor(Theme.muted)
                HStack(spacing: 10) {
                    number("\(c.i("completedTogether"))", c.i("completedTogether") > 1 ? "courses ensemble" : "course ensemble")
                    number(last.isEmpty ? "—" : last, "dernière course")
                }
                RPButton(title: c.b("blocked") ? "Débloquer" : "Bloquer", white: false, busy: busy != nil) { ask(c, "block") }
                RPButton(title: "Retirer de mes clients", white: false, tint: Theme.danger, busy: busy != nil) { ask(c, "remove") }
                Spacer()
            }.padding(18)
        }.preferredColorScheme(.dark)
    }

    /// La question s'affiche sur l'onglet, une fois la fiche refermée.
    private func ask(_ c: JSON, _ action: String) {
        expanded = nil
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { confirm = (c, action) }
    }

    private func number(_ value: String, _ label: String) -> some View {
        VStack(spacing: 2) {
            Text(value).font(.system(size: 21, weight: .bold)).foregroundColor(.white)
            Text(label).font(.system(size: 13)).foregroundColor(Theme.muted)
        }.frame(maxWidth: .infinity).padding(.vertical, 13).background(RoundedRectangle(cornerRadius: 16).fill(Theme.raised))
    }
}

// MARK: - Trafic (StrasDrive Gold)

struct WebTrafficView: View {
    @EnvironmentObject var session: Session
    @State private var gold: Bool?
    @State private var goldError = ""
    @State private var kind = "flight"
    @State private var direction = "arrival"
    @State private var data: JSON?
    @State private var error = ""
    /// Voie, porte ou terminal modifiés : écrits sur la carte concernée.
    @State private var notes: [String: [String: String]] = [:]
    @State private var selected: JSON?
    @State private var saved: [String] = []
    @State private var tick = 0
    @State private var showGold = false

    private var savedKey: String { "sd-saved-transports:\(session.user.s("id", "account"))" }

    var body: some View {
        WebScreen(links: AnyView(Group {
            NavigationLink(destination: GoldView(), isActive: $showGold) { EmptyView() }
        })) {
            if !goldError.isEmpty {
                WebTitle(text: "Trafic"); ErrorText(message: goldError)
                WebButton(title: "Réessayer", full: false) { Task { await loadGold() } }
            } else if gold == nil {
                ProgressView().frame(maxWidth: .infinity)
            } else if gold == false {
                WebTitle(text: "Trafic")
                Text("Les arrivées en gare et à l’aéroport sont incluses dans StrasDrive Gold.").foregroundColor(.white)
                WebButton(title: "Découvrir SDGold", primary: true) { showGold = true }
            } else {
                traffic
            }
        }
        .task { await loadGold(); saved = UserDefaults.standard.stringArray(forKey: savedKey) ?? [] }
        .task(id: tick) {
            while !Task.isCancelled {
                if gold == true { await loadBoard() }
                try? await Task.sleep(nanoseconds: gold == true ? 60_000_000_000 : 1_000_000_000)
            }
        }
        .sheet(item: Binding(get: { selected.map { IdentifiedJSON(json: $0) } }, set: { selected = $0?.json })) { wrap in
            detail(wrap.json)
        }
    }

    private func loadGold() async {
        goldError = ""
        do { gold = try await NativeAPI.shared.call("GET", "/drivers/me/gold").o("gold").b("active") } catch { goldError = error.localizedDescription }
    }

    private func loadBoard() async {
        do {
            let next = try await NativeAPI.shared.call("GET", "/drivers/me/discover?day=\(WebEarningsView.parisDay())")
            if let prev = data, prev.s("day") == next.s("day") {
                var old: [String: JSON] = [:]
                for it in prev.a("items") { old[it.s("id")] = it }
                for item in next.a("items") {
                    guard let o = old[item.s("id")] else { continue }
                    for (field, label) in [("platform", "Voie changée"), ("gate", "Porte changée"), ("terminal", "Terminal changé")] {
                        let before = o.s(field), after = item.s(field)
                        if !before.isEmpty && !after.isEmpty && before != after { notes[item.s("id"), default: [:]][field] = "\(label) : \(before) → \(after)" }
                    }
                }
            } else { notes = [:] }
            data = next; error = ""
        } catch { self.error = error.localizedDescription }
    }

    private func clock(_ iso: String) -> String { webFormatIso(iso, "HH:mm") }

    private func planned(_ item: JSON) -> Bool { item.s("status") == "scheduled" || ["", "Prévu", "Statut non publié"].contains(item.s("statusText")) }
    private func statusLabel(_ item: JSON) -> String { planned(item) ? "Prévu" : item.s("statusText") }
    private func statusColor(_ item: JSON) -> Color {
        switch item.s("status") {
        case "cancelled": return Color(sd: 0xFF5C5C)
        case "delayed": return Color(sd: 0xE9A23B)
        default: return planned(item) ? Color(sd: 0xA4A9B4) : Color(sd: 0x3FBF87)
        }
    }

    @ViewBuilder private var traffic: some View {
        let now = Date()
        let items = (data?.a("items") ?? []).filter {
            $0.s("kind") == kind && $0.s("direction") == direction && $0.s("status") != "completed" &&
                (webParseIso($0.s("actual", $0.s("estimated", $0.s("scheduled")))) ?? .distantPast) > now
        }
        HStack {
            WebTitle(text: "Trafic")
            Spacer()
            WebSquareIcon(icon: "arrow.clockwise") { tick += 1 }
        }
        HStack(spacing: 0) {
            ForEach([("flight", "Aéroport d'Entzheim", "airplane"), ("train", "Gare Centrale", "tram.fill")], id: \.0) { k, label, icon in
                let on = kind == k
                Button { kind = k } label: {
                    HStack(spacing: 8) {
                        Image(systemName: icon).foregroundColor(on ? WebTheme.accent : Color(sd: 0xA4A9B4))
                        Text(label).font(.system(size: 14.5, weight: .semibold)).foregroundColor(on ? WebTheme.accent : Color(sd: 0xA4A9B4)).multilineTextAlignment(.center)
                    }
                    .frame(maxWidth: .infinity, minHeight: 54)
                    .background(RoundedRectangle(cornerRadius: 20).fill(on ? Color(sd: 0x242428) : Color.clear))
                }.buttonStyle(TapStyle())
            }
        }
        .padding(5).background(RoundedRectangle(cornerRadius: 24).fill(WebTheme.stone))
        .overlay(RoundedRectangle(cornerRadius: 24).stroke(Color.white.opacity(0.08), lineWidth: 1))
        HStack(spacing: 7) {
            Image(systemName: "clock").font(.system(size: 13)).foregroundColor(Color(sd: 0xA4A9B4))
            Text("Aujourd'hui · \(webFormat(Date(), "EEEE d MMMM"))").font(.system(size: 12.5)).foregroundColor(Color(sd: 0xA4A9B4))
        }
        .padding(.horizontal, 14).padding(.vertical, 8)
        .background(Capsule().fill(WebTheme.stone)).overlay(Capsule().stroke(Color.white.opacity(0.08), lineWidth: 1))
        HStack(spacing: 10) {
            ForEach([("arrival", "Arrivées"), ("departure", "Départs")], id: \.0) { d, label in
                let on = direction == d
                Button { direction = d } label: {
                    Text(label).font(.system(size: 14.5, weight: .semibold)).foregroundColor(on ? .white : Color(sd: 0x6F737C))
                        .frame(maxWidth: .infinity, minHeight: 42)
                        .background(RoundedRectangle(cornerRadius: 14).fill(on ? Color(sd: 0x1A1A1D) : WebTheme.stone))
                        .overlay(RoundedRectangle(cornerRadius: 14).stroke(on ? Color(sd: 0xFFFFFF, alpha: 0.45) : Color.white.opacity(0.08), lineWidth: 1))
                }.buttonStyle(TapStyle())
            }
        }
        if !error.isEmpty { ErrorText(message: error); WebButton(title: "Réessayer", full: false) { tick += 1 } }
        if data == nil && error.isEmpty { ProgressView().frame(maxWidth: .infinity) }
        if data != nil && items.isEmpty {
            Text("Aucun flux \(direction == "arrival" ? "d'arrivée" : "de départ") répertorié pour le moment.")
                .font(.system(size: 15)).foregroundColor(Color(sd: 0xA4A9B4)).multilineTextAlignment(.center)
                .frame(maxWidth: .infinity).padding(.horizontal, 20).padding(.vertical, 28)
                .background(RoundedRectangle(cornerRadius: 20).fill(WebTheme.stone))
                .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color.white.opacity(0.14), style: StrokeStyle(lineWidth: 1, dash: [5, 4])))
        }
        ForEach(Array(items.enumerated()), id: \.offset) { _, item in
            if item.s("kind") == "train" { trainCard(item) } else { flightCard(item) }
        }
    }

    private func bookmark(_ item: JSON) -> some View {
        let isSaved = saved.contains(item.s("id"))
        return Button {
            saved = isSaved ? saved.filter { $0 != item.s("id") } : Array((saved + [item.s("id")]).suffix(300))
            UserDefaults.standard.set(saved, forKey: savedKey)
        } label: {
            Image(systemName: isSaved ? "bookmark.fill" : "bookmark").font(.system(size: 14)).foregroundColor(isSaved ? WebTheme.accent : Color(sd: 0xA4A9B4))
                .frame(width: 36, height: 36).background(Circle().fill(isSaved ? Color(sd: 0xFFFFFF, alpha: 0.15) : Color.white.opacity(0.05)))
        }.buttonStyle(TapStyle())
    }

    private func noteLines(_ item: JSON) -> some View {
        ForEach((notes[item.s("id")] ?? [:]).values.sorted(), id: \.self) { note in
            Text(note).font(.system(size: 12.5, weight: .semibold)).foregroundColor(Color(sd: 0xE9A23B))
        }
    }

    /// Train : départ et arrivée, chacun avec sa voie. Strasbourg en blanc.
    private func trainCard(_ item: JSON) -> some View {
        Button { selected = item } label: {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 10) {
                    Image(systemName: "tram.fill").font(.system(size: 17)).foregroundColor(.white)
                        .frame(width: 38, height: 38).background(RoundedRectangle(cornerRadius: 11).fill(Color.white.opacity(0.1)))
                    Text([item.s("carrier"), item.s("number")].filter { !$0.isEmpty }.joined(separator: " ")).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white).lineLimit(1)
                    Spacer(minLength: 4)
                    Text(statusLabel(item)).font(.system(size: 12, weight: .semibold)).foregroundColor(statusColor(item)).lineLimit(1).fixedSize()
                        .padding(.horizontal, 10).padding(.vertical, 5).background(Capsule().fill(statusColor(item).opacity(0.13)))
                }.padding(.trailing, 46)
                Rectangle().fill(Color(sd: 0x242428)).frame(height: 1).padding(.top, 12).padding(.bottom, 6)
                VStack(spacing: 0) {
                    trainEnd(item, from: true)
                    trainEnd(item, from: false)
                }
                .background(Rectangle().fill(Color(sd: 0x3A3A40)).frame(width: 2).padding(.vertical, 28).padding(.leading, 4), alignment: .leading)
                noteLines(item).padding(.top, 4)
            }
            .padding(14)
            .background(Color(sd: 0x141416)).clipShape(RoundedRectangle(cornerRadius: 18))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(TapStyle())
        .overlay(bookmark(item).padding(.top, 15).padding(.trailing, 14), alignment: .topTrailing)
    }

    private func trainEnd(_ item: JSON, from: Bool) -> some View {
        let here = from == (item.s("direction") == "departure") // cette ligne est Strasbourg
        let late = here && item.s("status") != "cancelled" && !item.s("estimated").isEmpty && item.s("estimated") != item.s("scheduled")
        let voie = here ? item.s("platform") : item.s("otherPlatform")
        let on = here && !voie.isEmpty
        return HStack(spacing: 12) {
            RoundedRectangle(cornerRadius: from ? 5 : 2).fill(from ? Color(sd: 0x3FBF87) : Color(sd: 0xFF5C5C)).frame(width: 10, height: 10)
            VStack(alignment: .leading, spacing: 1) {
                Text(from ? "Départ" : "Arrivée").font(.system(size: 11.5)).foregroundColor(Color(sd: 0xA4A9B4))
                Text(here ? "Strasbourg" : item.s("city", "—")).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white).lineLimit(1)
            }
            Spacer(minLength: 4)
            if here {
                HStack(spacing: 6) {
                    if late { Text(clock(item.s("scheduled"))).font(.system(size: 13)).strikethrough().foregroundColor(Color(sd: 0x6F737C)) }
                    Text(clock(late ? item.s("estimated") : item.s("scheduled"))).font(.system(size: 17, weight: .bold)).foregroundColor(late ? Color(sd: 0xE9A23B) : .white)
                }.fixedSize()
            }
            VStack(spacing: 0) {
                Text("Voie").font(.system(size: 10)).foregroundColor(on ? Color(sd: 0x55585F) : Color(sd: 0xA4A9B4))
                Text(voie.isEmpty ? "–" : voie).font(.system(size: 17, weight: .bold)).foregroundColor(on ? .black : (voie.isEmpty ? Color(sd: 0x6F737C) : .white)).lineLimit(1)
            }
            .padding(.horizontal, 6).frame(minWidth: 52, minHeight: 46)
            .background(RoundedRectangle(cornerRadius: 12).fill(on ? Color.white : (voie.isEmpty ? Color(sd: 0x1A1A1D) : Color(sd: 0x242428))))
        }.frame(minHeight: 56)
    }

    private func flightCard(_ item: JSON) -> some View {
        HStack(spacing: 0) {
            Button { selected = item } label: {
                HStack(spacing: 12) {
                    Image(systemName: item.s("kind") == "flight" ? "airplane" : "tram.fill").foregroundColor(WebTheme.accent)
                        .frame(width: 44, height: 44).background(RoundedRectangle(cornerRadius: 12).fill(Color(sd: 0xFFFFFF, alpha: 0.1)))
                    VStack(alignment: .leading, spacing: 2) {
                        HStack {
                            Text(clock(item.s("scheduled"))).font(.system(size: 15, weight: .bold)).foregroundColor(.white)
                            if item.s("status") != "cancelled" && !item.s("estimated").isEmpty && item.s("estimated") != item.s("scheduled") {
                                Text("→ \(clock(item.s("estimated")))").font(.system(size: 15, weight: .bold)).foregroundColor(Color(sd: 0xE9A23B))
                            }
                            Spacer()
                            Text(statusLabel(item)).font(.system(size: 11.5, weight: .semibold)).foregroundColor(statusColor(item))
                        }
                        Text("\(item.s("number")) · \(item.s("city", "Strasbourg"))").font(.system(size: 14.5, weight: .semibold)).foregroundColor(.white)
                        Text([item.s("carrier"), item.s("platform").isEmpty ? "" : "Voie \(item.s("platform"))", item.s("terminal").isEmpty ? "" : "T\(item.s("terminal"))", item.s("gate").isEmpty ? "" : "Porte \(item.s("gate"))"].filter { !$0.isEmpty }.joined(separator: " · "))
                            .font(.system(size: 12.5)).foregroundColor(Color(sd: 0xA4A9B4))
                        ForEach((notes[item.s("id")] ?? [:]).values.sorted(), id: \.self) { note in
                            Text(note).font(.system(size: 12.5, weight: .semibold)).foregroundColor(Color(sd: 0xE9A23B))
                        }
                    }
                }.padding(14)
            }.buttonStyle(TapStyle())
            bookmark(item).padding(.trailing, 10)
        }
        .background(RoundedRectangle(cornerRadius: 18).fill(WebTheme.stone))
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(WebTheme.cardLine, lineWidth: 1))
    }

    private func detail(_ sel: JSON) -> some View {
        let rows: [(String, String)] = [
            ("Trajet", sel.s("direction") == "arrival" ? "\(sel.s("city")) → Strasbourg" : "Strasbourg → \(sel.s("city"))"),
            ("Heure prévue", clock(sel.s("scheduled"))), ("Heure estimée", clock(sel.s("estimated"))), ("Statut", statusLabel(sel)),
            ("Transporteur", sel.s("carrier")), ("Voie à Strasbourg", sel.s("platform")), ("Voie à \(sel.s("city"))", sel.s("otherPlatform")), ("Porte", sel.s("gate")), ("Terminal", sel.s("terminal")),
            ("Dernière mise à jour", clock(sel.s("updatedAt"))),
        ].filter { !$0.1.isEmpty }
        return WebScreen {
            HStack {
                Text("\(sel.s("number")) · \(sel.s("city"))").font(.system(size: 20, weight: .bold)).foregroundColor(.white)
                Spacer(minLength: 8)
                CloseX { selected = nil }
            }
            ForEach(rows, id: \.0) { label, value in
                HStack { Text(label).foregroundColor(Theme.muted); Spacer(); Text(value).fontWeight(.semibold).foregroundColor(.white) }.font(.system(size: 14))
            }
        }
    }
}

struct IdentifiedJSON: Identifiable {
    let json: JSON
    var id: String { json.s("id", UUID().uuidString) }
}

// MARK: - Favori (passager)

struct WebFavoriteView: View {
    @ObservedObject private var flow = RiderFlow.shared
    @State private var driver: JSON?
    @State private var recent: [JSON]?
    @State private var loading = true
    @State private var error = ""
    @State private var scan = false
    @State private var removing = false
    @State private var adding = ""
    @State private var live: JSON = [:]
    private var position: (Double, Double)? {
        let p = live.o("position")
        return live.s("status") == "online" && p.has("lat") ? (p.d("lat"), p.d("lng")) : nil
    }

    var body: some View {
        WebScreen(rider: true, links: AnyView(NavigationLink(destination: ScanFavoriteView(), isActive: $scan) { EmptyView() })) {
            WebTitle(text: "Chauffeur favori", rider: true)
            ErrorText(message: error)
            if loading { ProgressView().frame(maxWidth: .infinity) }
            else if let d = driver { chosen(d) }
            else { empty }
        }
        .onAppear { Task { await load() } }
        .onChange(of: flow.tab) { if $0 == 1 { Task { await load() } } }
        .task(id: driver?.s("id") ?? "") { await follow(driver?.s("id") ?? "") }
        .alert(isPresented: $removing) {
            Alert(title: Text("Retirer ce chauffeur de vos favoris ?"), message: Text("Il en sera informé."), primaryButton: .destructive(Text("Retirer")) { remove() }, secondaryButton: .cancel(Text("Garder")))
        }
    }

    @ViewBuilder private var empty: some View {
        RPHero(icon: "heart", title: "Gardez votre chauffeur préféré", text: "Choisissez-le en commandant : il reçoit la course en premier.") {
            RPButton(title: "Scanner son QR code", icon: "qrcode.viewfinder") { scan = true }
        }
        if let list = recent {
            if list.isEmpty {
                RPTitle(text: "Comment ça marche")
                RPBox {
                    RPStep(mark: "1", title: "Trouvez-le", detail: "Scannez son QR code, ou choisissez-le après une course.")
                    RPLine()
                    RPStep(mark: "2", title: "Commandez", detail: "Il s’affiche en haut, avec son temps d’arrivée.")
                    RPLine()
                    RPStep(mark: "3", title: "Il reçoit la course en premier", detail: "S’il ne répond pas, un autre chauffeur arrive.")
                }
            } else {
                RPTitle(text: "Vos derniers chauffeurs")
                RPBox {
                    ForEach(Array(list.enumerated()), id: \.offset) { i, d in
                        if i > 0 { RPLine() }
                        recentRow(d)
                    }
                }
            }
        }
    }

    private func recentRow(_ d: JSON) -> some View {
        let rides = d.i("rides")
        let parts = [d.has("rating") ? starText(d.d("rating")) : "", webFormatIso(d.s("lastAt"), "d MMMM"), rides > 1 ? "\(rides) courses" : ""]
        return HStack(spacing: 12) {
            WebAvatar(name: d.s("name"), url: d.s("avatar"), size: 46)
            RPText(title: d.s("name"), detail: parts.filter { !$0.isEmpty }.joined(separator: " · "))
            if adding == d.s("id") { ProgressView().tint(.white).frame(width: 44, height: 44) }
            else { RPRound(icon: "heart", label: "Ajouter \(d.s("name")) en favori") { add(d.s("id")) } }
        }.padding(.vertical, 10)
    }

    @ViewBuilder private func chosen(_ d: JSON) -> some View {
        let v = d.o("vehicle")
        let car = [v.s("make"), v.s("model"), v.s("color")].filter { !$0.isEmpty }.joined(separator: " ")
        let state = live.s("availability", live.isEmpty ? "" : "offline")
        let first = d.s("name").split(separator: " ").first.map(String.init) ?? "lui"
        RPPanel {
            HStack(spacing: 14) {
                WebAvatar(name: d.s("name"), url: d.s("avatar"), size: 74)
                VStack(alignment: .leading, spacing: 3) {
                    Text(d.s("name", "Votre chauffeur")).font(.system(size: 20, weight: .bold)).foregroundColor(.white).lineLimit(1)
                    Text([d.has("rating") ? starText(d.d("rating")) : "", car].filter { !$0.isEmpty }.joined(separator: " · ")).font(.system(size: 13)).foregroundColor(Theme.muted).lineLimit(1)
                    FavoriteState(state: state, minutes: live.has("etaMinutes") ? live.i("etaMinutes") : nil)
                }
                Spacer(minLength: 0)
                Image(systemName: "heart.fill").font(.system(size: 22)).foregroundColor(.white)
            }
            HStack(spacing: 10) {
                number("\(d.i("completedTogether"))", d.i("completedTogether") > 1 ? "courses ensemble" : "course ensemble")
                number(d.has("yourRating") ? "\(d.i("yourRating")) ★" : "–", "votre note")
            }.padding(.vertical, 14)
            RPButton(title: "Commander avec \(first)", icon: "car.fill") { flow.order(nil, favorite: true) }
                .disabled(state != "available").opacity(state == "available" ? 1 : 0.5)
        }
        if position != nil {
            WebFavoriteMap(position: position).frame(height: 200).clipShape(RoundedRectangle(cornerRadius: 20))
                .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
        }
        RPBox {
            RPLink(icon: "calendar", title: "Réserver pour plus tard", square: false) { flow.book(nil) }
            RPLine()
            RPLink(icon: "qrcode.viewfinder", title: "Changer de chauffeur favori", square: false) { scan = true }
            RPLine()
            RPLink(icon: "heart.slash", title: "Retirer des favoris", danger: true, square: false) { removing = true }
        }
    }

    private func number(_ value: String, _ name: String) -> some View {
        VStack(spacing: 2) {
            Text(value).font(.system(size: 19, weight: .bold)).foregroundColor(.white)
            Text(name).font(.system(size: 13)).foregroundColor(Theme.muted)
        }.frame(maxWidth: .infinity).padding(.vertical, 11).background(RoundedRectangle(cornerRadius: 14).fill(Color.white.opacity(0.05)))
    }

    private func load() async {
        do {
            let res = try await NativeAPI.shared.call("GET", "/riders/me/favorite")
            driver = res.has("driver") ? res.o("driver") : nil; error = ""
            if driver == nil { recent = (try? await NativeAPI.shared.call("GET", "/riders/me/recent-drivers"))?.a("drivers") ?? [] }
        } catch { self.error = error.localizedDescription }
        loading = false
    }

    /// État et position relus toutes les 5 secondes, seulement quand l'onglet est ouvert.
    private func follow(_ id: String) async {
        live = [:]
        guard !id.isEmpty else { return }
        while !Task.isCancelled {
            if flow.tab == 1 {
                var path = "/riders/me/favorite/location"
                if let here = NativeLocation.shared.last { path += "?lat=\(here.coordinate.latitude)&lng=\(here.coordinate.longitude)" }
                if let res = try? await NativeAPI.shared.call("GET", path) { live = res.s("driverId") == id ? res : ["availability": "offline"] }
            }
            try? await Task.sleep(nanoseconds: 5_000_000_000)
        }
    }

    private func add(_ id: String) {
        adding = id; error = ""
        Task {
            do { _ = try await NativeAPI.shared.call("POST", "/riders/me/favorite", body: ["driverId": id]); await load() }
            catch { self.error = error.localizedDescription }
            adding = ""
        }
    }

    private func remove() {
        Task {
            do { _ = try await NativeAPI.shared.call("DELETE", "/riders/me/favorite"); driver = nil; await load() }
            catch { self.error = error.localizedDescription }
        }
    }
}

/// « Disponible · 4 min », « En course » ou « Hors ligne ».
struct FavoriteState: View {
    let state: String
    let minutes: Int?
    var body: some View {
        let tint: Color = state == "available" ? Theme.ok : state == "busy" ? Theme.warning : Theme.muted
        let text = state == "available" ? "Disponible" + (minutes.map { " · \($0) min" } ?? "") : state == "busy" ? "En course" : state.isEmpty ? "Vérification…" : "Hors ligne"
        return HStack(spacing: 6) {
            Circle().fill(tint).frame(width: 8, height: 8)
            Text(text).font(.system(size: 13.5, weight: .semibold)).foregroundColor(tint)
        }
    }
}

/// Carte du chauffeur favori : rond #17212D cerclé d'or avec voiture, centrée sur lui (ou Strasbourg).
struct WebFavoriteMap: View {
    let position: (Double, Double)?
    @State private var region = MKCoordinateRegion(center: CLLocationCoordinate2D(latitude: 48.5734, longitude: 7.7521), span: MKCoordinateSpan(latitudeDelta: 0.06, longitudeDelta: 0.06))
    private struct Pin: Identifiable { let id = "favorite"; let coordinate: CLLocationCoordinate2D }
    var body: some View {
        let pins = position.map { [Pin(coordinate: CLLocationCoordinate2D(latitude: $0.0, longitude: $0.1))] } ?? []
        Map(coordinateRegion: $region, annotationItems: pins) { pin in
            MapAnnotation(coordinate: pin.coordinate) {
                Image(systemName: "car.fill").font(.system(size: 14)).foregroundColor(Color(sd: 0xFFFFFF))
                    .frame(width: 34, height: 34).background(Circle().fill(Color(sd: 0x1A1A1D)))
                    .overlay(Circle().stroke(Color(sd: 0xFFFFFF), lineWidth: 2))
            }
        }
        .colorScheme(.dark)
        .onChange(of: position?.0) { _ in
            if let p = position { region.center = CLLocationCoordinate2D(latitude: p.0, longitude: p.1); region.span = MKCoordinateSpan(latitudeDelta: 0.02, longitudeDelta: 0.02) }
        }
    }
}

/// La carte bouge sous l'épingle : l'arrivée est au centre.
struct MapPickSheet: View {
    let onPick: (Place) -> Void
    @Environment(\.presentationMode) private var presentation
    @State private var region = MKCoordinateRegion(center: NativeLocation.shared.last?.coordinate ?? CLLocationCoordinate2D(latitude: 48.5734, longitude: 7.7521), span: MKCoordinateSpan(latitudeDelta: 0.012, longitudeDelta: 0.012))
    @State private var busy = false

    var body: some View {
        NavigationView {
            ZStack {
                Map(coordinateRegion: $region, showsUserLocation: true).colorScheme(.dark).ignoresSafeArea(edges: .bottom)
                Image(systemName: "mappin").font(.system(size: 38, weight: .bold)).foregroundColor(.white).shadow(radius: 4).offset(y: -19).allowsHitTesting(false)
                VStack { Spacer(); RPButton(title: "Aller ici", busy: busy) { pick() }.padding(16) }
            }.sheetBar("Où allez-vous ?") { presentation.wrappedValue.dismiss() }
        }.preferredColorScheme(.dark)
    }

    private func pick() {
        busy = true
        let lat = region.center.latitude, lng = region.center.longitude
        Task {
            var address = "Point sur la carte"
            if let res = try? await NativeAPI.shared.call("GET", "/geo/search?reverse=1&lat=\(lat)&lng=\(lng)"), let first = res.a("results").first { address = first.s("address", address) }
            busy = false
            presentation.wrappedValue.dismiss()
            onPick(Place(name: address, address: address, lat: lat, lng: lng))
        }
    }
}

// MARK: - Réservation : adresse, vol ou train

struct WebTransportView: View {
    private static let airport = Place(name: "Aéroport de Strasbourg · SXB", address: "Aéroport de Strasbourg · SXB", lat: 48.5385, lng: 7.6282)
    private static let station = Place(name: "Gare de Strasbourg", address: "Gare de Strasbourg", lat: 48.5851, lng: 7.7346)
    @ObservedObject private var flow = RiderFlow.shared
    @State private var mode = "address"
    @State private var direction = "departure"
    @State private var search = ""
    @State private var board: JSON?
    @State private var boardError = false
    @State private var transport: JSON?
    @State private var pickup: Place?
    @State private var dropoff: Place?
    @State private var date = WebTransportView.firstSlot()
    @State private var requests: [JSON] = []
    @State private var listOpen = false
    @State private var price = false
    @State private var error = ""
    @State private var info = ""

    private static func firstSlot() -> Date {
        let step = 300.0
        return Date(timeIntervalSince1970: (Date().addingTimeInterval(3600).timeIntervalSince1970 / step).rounded(.up) * step)
    }
    private var calendar: Calendar { var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "Europe/Paris") ?? .current; return c }

    var body: some View {
        WebScreen(rider: true) {
            HStack {
                WebTitle(text: "Réservation", rider: true)
                Spacer()
                Button { listOpen = true } label: {
                    HStack(spacing: 7) { Image(systemName: "calendar").font(.system(size: 14, weight: .semibold)); Text("\(requests.count)").font(.system(size: 14, weight: .bold)) }
                        .foregroundColor(.white).padding(.horizontal, 14).frame(minHeight: 42).background(Capsule().fill(Theme.raised)).overlay(Capsule().stroke(Color(sd: 0x2F2F33), lineWidth: 1))
                }.buttonStyle(TapStyle()).accessibilityLabel("Mes réservations : \(requests.count)")
            }
            RPSegment(options: [("address", "Adresse", "mappin"), ("flight", "Vol", "airplane"), ("train", "Train", "tram.fill")], value: $mode)
            if mode == "address" { address } else { schedule }
        }
        .task {
            while !Task.isCancelled {
                if flow.tab == 2 || board == nil {
                    if let b = try? await NativeAPI.shared.call("GET", "/riders/me/transport-board?day=\(WebEarningsView.parisDay())") { board = b; boardError = false } else { boardError = true }
                    await load()
                }
                try? await Task.sleep(nanoseconds: 30_000_000_000)
            }
        }
        .onChange(of: flow.tab) { if $0 == 2 { take(); Task { await load() } } }
        .onChange(of: mode) { _ in search = "" }
        .onAppear { take() }
        .sheet(isPresented: $price) {
            if let p = pickup, let d = dropoff {
                PriceSheet(pickup: p, dropoff: d, summary: upperFirst(webFormat(date, "EEEE d MMMM 'à' HH:mm")), confirm: "Réserver") { vehicle, payment, total in try await book(vehicle, payment, total) }
            }
        }
        .sheet(isPresented: $listOpen) { ReservationsSheet(requests: $requests, reload: load) }
    }

    @ViewBuilder private var address: some View {
        if let t = transport {
            HStack(spacing: 10) {
                Image(systemName: t.s("kind") == "flight" ? "airplane" : "tram.fill").foregroundColor(.white)
                Text("\(t.s("number")) · \(t.s("city", "Strasbourg")) · \(webFormatIso(t.s("estimated", t.s("scheduled")), "HH:mm"))").font(.system(size: 14)).foregroundColor(Theme.muted).lineLimit(1)
                Spacer()
                RPSmall(title: "Retirer") { transport = nil }
            }
        }
        RPRoute(pickup: $pickup, dropoff: $dropoff) { error = $0 }
        RPTitle(text: "Quel jour ?")
        days
        HStack {
            Label("Une date plus loin", systemImage: "calendar").font(.system(size: 14)).foregroundColor(Theme.muted)
            Spacer()
            DatePicker("", selection: $date, in: Date()..., displayedComponents: .date).labelsHidden().colorScheme(.dark).environment(\.locale, Locale(identifier: "fr_FR"))
        }
        RPTitle(text: "À quelle heure ?")
        RPHour(date: $date)
        ErrorText(message: error)
        if !info.isEmpty { Text(info).font(.system(size: 14)).foregroundColor(Theme.ok) }
        RPButton(title: "Voir le prix") { check() }
    }

    private var days: some View {
        let today = calendar.startOfDay(for: Date())
        let list: [Date] = (0..<14).compactMap { calendar.date(byAdding: .day, value: $0, to: today) }
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 7) {
                ForEach(Array(list.enumerated()), id: \.offset) { i, day in
                    let on = calendar.isDate(day, inSameDayAs: date)
                    Button { setDay(day) } label: {
                        VStack(spacing: 1) {
                            Text(i == 0 ? "Auj." : upperFirst(webFormat(day, "EEE"))).font(.system(size: 12)).foregroundColor(on ? Color(sd: 0x55585F) : Theme.muted)
                            Text(webFormat(day, "d")).font(.system(size: 18, weight: .bold)).foregroundColor(on ? .black : .white)
                        }
                        .frame(width: 54, height: 62).background(RoundedRectangle(cornerRadius: 15).fill(on ? Color.white : Theme.card))
                        .overlay(RoundedRectangle(cornerRadius: 15).stroke(on ? Color.clear : Color(sd: 0x2F2F33), lineWidth: 1))
                    }.buttonStyle(TapStyle())
                }
            }
        }
    }

    private func setDay(_ day: Date) {
        let time = calendar.dateComponents([.hour, .minute], from: date)
        if let next = calendar.date(bySettingHour: time.hour ?? 8, minute: time.minute ?? 0, second: 0, of: day) { date = next }
    }

    @ViewBuilder private var schedule: some View {
        let flight = mode == "flight"
        let items = shown
        RPSegment(options: [("departure", "Je pars", ""), ("arrival", "J’arrive", "")], value: $direction, soft: true)
        TextField(flight ? "Numéro de vol ou ville" : "Numéro de train ou ville", text: $search).font(.system(size: 16)).foregroundColor(.white).disableAutocorrection(true)
            .padding(.horizontal, 16).frame(minHeight: 52).background(RoundedRectangle(cornerRadius: 16).fill(Theme.card)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
        RPTitle(text: direction == "departure" ? "Prochains départs" : "Prochaines arrivées")
        RPBox {
            if items.isEmpty { RPEmpty(text: board == nil ? (boardError ? "Horaires indisponibles pour le moment." : "Chargement…") : flight ? "Aucun vol pour le moment." : "Aucun train pour le moment.") }
            ForEach(Array(items.enumerated()), id: \.offset) { i, item in
                if i > 0 { RPLine() }
                transportRow(item)
            }
        }
        Label(flight ? "L’adresse de l’aéroport et l’heure se remplissent toutes seules." : "L’adresse de la gare et l’heure se remplissent toutes seules.", systemImage: "clock").font(.system(size: 13.5)).foregroundColor(Theme.muted)
    }

    private var shown: [JSON] {
        let words = search.trimmingCharacters(in: .whitespaces).lowercased()
        return (board?.a("items") ?? []).filter { item in
            guard item.s("kind") == mode, item.s("direction") == direction, !["completed", "cancelled"].contains(item.s("status")) else { return false }
            return words.isEmpty || "\(item.s("number")) \(item.s("city"))".lowercased().contains(words)
        }
    }

    private func transportRow(_ item: JSON) -> some View {
        let late = item.s("status") == "delayed"
        let parts = [item.s("number"), item.s("platform").isEmpty ? "" : "Voie \(item.s("platform"))", item.s("statusText")]
        return HStack(spacing: 12) {
            Text(webFormatIso(item.s("scheduled"), "HH:mm")).font(.system(size: 17, weight: .bold)).foregroundColor(.white).frame(width: 54, alignment: .leading)
            RPText(title: item.s("city", "Strasbourg"), detail: parts.filter { !$0.isEmpty }.joined(separator: " · "), tint: late ? Theme.warning : Theme.muted)
            RPSmall(title: "Choisir", white: true) { choose(item) }
        }.padding(.vertical, 11)
    }

    private func choose(_ item: JSON) {
        let flight = item.s("kind") == "flight", arrival = item.s("direction") == "arrival"
        let hub = flight ? WebTransportView.airport : WebTransportView.station
        guard let at = webParseIso(item.s("estimated", item.s("scheduled"))) else { return }
        // Arrivée : 20 min pour sortir. Départ : 1 h 45 avant un vol, 40 min avant un train.
        date = at.addingTimeInterval((arrival ? 20 : flight ? -105 : -40) * 60)
        if arrival { pickup = hub; if dropoff?.address == hub.address { dropoff = nil } } else { dropoff = hub; if pickup?.address == hub.address { pickup = nil } }
        transport = item; error = ""; info = ""; mode = "address"
    }

    /// « Plus tard » depuis Voyager : le trajet est déjà rempli.
    private func take() {
        guard flow.tab == 2, let trip = flow.later else { return }
        pickup = trip.pickup; dropoff = trip.dropoff; mode = "address"; transport = nil; flow.later = nil
    }

    private func check() {
        info = ""
        guard pickup != nil, dropoff != nil else { error = "Choisissez le départ et l’arrivée."; return }
        guard date.timeIntervalSinceNow >= 20 * 60 else { error = "Réservez au moins 20 minutes à l’avance. Pour partir tout de suite, utilisez Voyager."; return }
        error = ""; price = true
    }

    private func book(_ vehicle: String, _ payment: String, _ total: Double) async throws {
        guard let p = pickup, let d = dropoff else { return }
        _ = try await NativeAPI.shared.call("POST", "/riders/me/scheduled-requests", body: [
            "kind": "transport", "pickupAddress": p.address, "dropoffAddress": d.address, "pickup": ["lat": p.lat, "lng": p.lng], "dropoff": ["lat": d.lat, "lng": d.lng],
            "transportType": transport?.s("kind", "flight") ?? "flight", "transportNumber": transport?.s("number", "RESERVATION") ?? "RESERVATION",
            "scheduledAt": ISO8601DateFormatter().string(from: date), "vehicleType": vehicle, "paymentMethod": payment, "estimatedPrice": total,
        ])
        info = "C’est réservé. Vous serez prévenu dès qu’un chauffeur accepte."
        pickup = nil; dropoff = nil; transport = nil; date = WebTransportView.firstSlot()
        await load()
    }

    private func load() async {
        if let res = try? await NativeAPI.shared.call("GET", "/riders/me/scheduled-requests") {
            requests = res.a("requests").filter { $0.s("kind") == "transport" && $0.s("status") != "canceled" }
        }
    }
}

/// Mes réservations à venir.
struct ReservationsSheet: View {
    @Binding var requests: [JSON]
    let reload: () async -> Void
    @Environment(\.presentationMode) private var presentation
    @State private var cancelId = ""
    @State private var asking = false
    @State private var error = ""

    var body: some View {
        NavigationView {
            ZStack {
                Theme.bg.ignoresSafeArea()
                ScrollView {
                    VStack(alignment: .leading, spacing: 11) {
                        ErrorText(message: error)
                        if requests.isEmpty { RPEmpty(text: "Aucune réservation à venir.") }
                        ForEach(Array(requests.enumerated()), id: \.offset) { _, item in card(item) }
                    }.padding(16)
                }
            }.sheetBar("Mes réservations") { presentation.wrappedValue.dismiss() }
        }
        .preferredColorScheme(.dark)
        .alert(isPresented: $asking) {
            Alert(title: Text("Annuler cette réservation ?"), primaryButton: .destructive(Text("Annuler la réservation")) { cancel() }, secondaryButton: .cancel(Text("Garder")))
        }
    }

    private func card(_ item: JSON) -> some View {
        let state = item.s("status")
        let text = state == "confirmed" ? "Chauffeur trouvé" : state == "modified_pending" ? "Le chauffeur doit confirmer la modification" : "En attente d’un chauffeur"
        return RPPanel {
            HStack {
                Text(upperFirst(webFormatIso(item.s("scheduled_at"), "EEEE d MMMM, HH:mm"))).font(.system(size: 16, weight: .bold)).foregroundColor(.white)
                Spacer()
                if item.has("estimated_price") { Text(euro(item.d("estimated_price"))).font(.system(size: 16, weight: .bold)).foregroundColor(.white) }
            }
            Text(item.s("pickup_address")).font(.system(size: 13.5)).foregroundColor(Theme.muted).padding(.top, 8)
            Text("→ \(item.s("dropoff_address"))").font(.system(size: 13.5)).foregroundColor(Theme.muted).padding(.top, 2)
            Text(text + (item.b("recurring") ? " · \(item.s("label", "Trajet récurrent"))" : "")).font(.system(size: 13.5, weight: .semibold)).foregroundColor(state == "confirmed" ? Theme.ok : Theme.warning).padding(.top, 9)
            RPSmall(title: "Annuler", tint: Theme.danger) { cancelId = item.s("id"); asking = true }.padding(.top, 11)
        }
    }

    private func cancel() {
        let id = cancelId; error = ""
        Task {
            do { _ = try await NativeAPI.shared.call("DELETE", "/riders/me/scheduled-requests", body: ["id": id]) } catch { self.error = error.localizedDescription }
            await reload()
        }
    }
}

// MARK: - Récurrents

private let weekDays: [(Int, String, String)] = [(1, "L", "lundi"), (2, "M", "mardi"), (3, "M", "mercredi"), (4, "J", "jeudi"), (5, "V", "vendredi"), (6, "S", "samedi"), (0, "D", "dimanche")]
private func tripIcon(_ label: String) -> String { label == "Travail" ? "briefcase" : label == "École" ? "graduationcap" : label == "Loisirs" ? "sportscourt" : "repeat" }
private func tripDay(_ iso: String) -> String { upperFirst(webFormatIso(iso, "EEEE d 'à' HH:mm")) }

struct WebRecurringView: View {
    @ObservedObject private var flow = RiderFlow.shared
    @State private var trips: [JSON]?
    @State private var adding = false
    @State private var openId: OpenTrip?
    @State private var busy = false
    @State private var error = ""
    struct OpenTrip: Identifiable { let id: String }

    var body: some View {
        WebScreen(rider: true) {
            if let list = trips {
                if list.isEmpty && error.isEmpty { WebTitle(text: "Trajets récurrents", rider: true); NewTripForm { Task { await load() } } }
                else { cards(list) }
            } else { WebTitle(text: "Trajets récurrents", rider: true); ProgressView().frame(maxWidth: .infinity) }
        }
        .task { await load() }
        .onChange(of: flow.tab) { if $0 == 3 { Task { await load() } } }
        .sheet(isPresented: $adding) {
            NavigationView {
                ZStack {
                    Theme.bg.ignoresSafeArea()
                    ScrollView { VStack(alignment: .leading, spacing: 14) { NewTripForm { adding = false; Task { await load() } } }.padding(16) }
                }.sheetBar("Nouveau trajet") { adding = false }
            }.preferredColorScheme(.dark)
        }
        .sheet(item: $openId) { open in
            TripSheet(trip: trips?.first { $0.s("id") == open.id } ?? [:], busy: busy, error: error, act: act) { openId = nil }
        }
    }

    @ViewBuilder private func cards(_ list: [JSON]) -> some View {
        HStack {
            WebTitle(text: "Trajets récurrents", rider: true)
            Spacer()
            RPRound(icon: "plus", white: true, label: "Ajouter un trajet") { adding = true }
        }
        ForEach(Array(list.enumerated()), id: \.offset) { _, trip in card(trip) }
        if let next = nextRide(list) {
            Label("Prochain : \(tripDay(next.0)), \(next.1)", systemImage: "clock").font(.system(size: 14)).foregroundColor(Theme.muted)
        }
        ErrorText(message: error)
        RPButton(title: "Ajouter un trajet", icon: "plus", white: false) { adding = true }
    }

    private func nextRide(_ list: [JSON]) -> (String, String)? {
        var found: [(String, String)] = []
        for trip in list where !trip.b("paused") {
            for item in trip.a("occurrences") where item.s("status") != "skipped" { found.append((item.s("at"), trip.s("label"))) }
        }
        return found.min { (webParseIso($0.0) ?? .distantFuture) < (webParseIso($1.0) ?? .distantFuture) }
    }

    private func card(_ trip: JSON) -> some View {
        let paused = trip.b("paused")
        let days = (trip["days"] as? [NSNumber])?.map { $0.intValue } ?? []
        return RPPanel {
            HStack(spacing: 12) {
                Button { openId = OpenTrip(id: trip.s("id")) } label: {
                    HStack(spacing: 12) {
                        RPIcon(icon: tripIcon(trip.s("label")))
                        RPText(title: trip.s("label"), detail: "\(shortAddress(trip.s("pickup"))) → \(shortAddress(trip.s("dropoff")))")
                    }.opacity(paused ? 0.5 : 1).contentShape(Rectangle())
                }.buttonStyle(TapStyle())
                RPSwitch(on: !paused, label: paused ? "Reprendre ce trajet" : "Mettre en pause") { act(trip.s("id"), paused ? "resume" : "pause", nil) }.disabled(busy)
            }
            HStack(spacing: 5) {
                ForEach(weekDays, id: \.0) { day in
                    let on = days.contains(day.0)
                    Text(day.1).font(.system(size: 12.5, weight: .bold)).foregroundColor(on ? .black : Color(sd: 0x6F737C))
                        .frame(width: 29, height: 29).background(Circle().fill(on ? Color.white : Color.white.opacity(0.05)))
                }
                Spacer()
                Text(trip.s("time")).font(.system(size: 20, weight: .bold)).foregroundColor(.white)
            }.padding(.top, 13).opacity(paused ? 0.5 : 1)
        }
    }

    private func load() async {
        do { trips = try await NativeAPI.shared.call("GET", "/riders/me/scheduled-requests").a("trips"); error = "" }
        catch { self.error = error.localizedDescription; if trips == nil { trips = [] } }
    }

    private func act(_ group: String, _ action: String, _ occurrence: String?) {
        guard !busy else { return }
        busy = true; error = ""
        var body: JSON = ["groupId": group, "action": action]
        if let id = occurrence { body["occurrenceId"] = id }
        Task {
            do {
                trips = try await NativeAPI.shared.call("PATCH", "/riders/me/scheduled-requests", body: body).a("trips")
                if action == "delete" { openId = nil }
            } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

/// Un trajet ouvert : les courses des 7 prochains jours, à sauter ou à remettre.
private struct TripSheet: View {
    let trip: JSON
    let busy: Bool
    let error: String
    let act: (String, String, String?) -> Void
    let close: () -> Void
    @State private var asking = false

    var body: some View {
        let id = trip.s("id"), paused = trip.b("paused")
        let rides = trip.a("occurrences")
        return NavigationView {
            ZStack {
                Theme.bg.ignoresSafeArea()
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        RPBox {
                            HStack(spacing: 12) {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(trip.s("pickup")).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white)
                                    Text("→ \(trip.s("dropoff"))").font(.system(size: 14)).foregroundColor(Theme.muted)
                                }
                                Spacer()
                                RPSwitch(on: !paused, label: paused ? "Reprendre ce trajet" : "Mettre en pause") { act(id, paused ? "resume" : "pause", nil) }.disabled(busy)
                            }.padding(.vertical, 12)
                            RPLine()
                            time("Aller", trip.s("time"))
                            if !trip.s("returnTime").isEmpty { RPLine(); time("Retour", trip.s("returnTime")) }
                        }
                        RPTitle(text: "Les 7 prochains jours")
                        RPBox {
                            if paused { RPEmpty(text: "Ce trajet est en pause.") }
                            else if rides.isEmpty { RPEmpty(text: "Aucune course prévue.") }
                            else {
                                ForEach(Array(rides.enumerated()), id: \.offset) { i, item in
                                    if i > 0 { RPLine() }
                                    ride(item)
                                }
                            }
                        }
                        ErrorText(message: error)
                        RPButton(title: "Supprimer ce trajet", white: false, tint: Theme.danger) { asking = true }.disabled(busy)
                    }.padding(16)
                }
            }.sheetBar(trip.s("label", "Trajet"), close: close)
        }
        .preferredColorScheme(.dark)
        .alert(isPresented: $asking) {
            Alert(title: Text("Supprimer ce trajet ?"), message: Text("Ses prochaines courses seront annulées."), primaryButton: .destructive(Text("Supprimer")) { act(id, "delete", nil) }, secondaryButton: .cancel(Text("Garder")))
        }
    }

    private func time(_ name: String, _ value: String) -> some View {
        HStack { Text(name).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white); Spacer(); Text(value).font(.system(size: 17, weight: .bold)).foregroundColor(.white) }.padding(.vertical, 14)
    }

    private func ride(_ item: JSON) -> some View {
        let state = item.s("status"), skipped = state == "skipped"
        let text = (state == "confirmed" ? "Chauffeur trouvé" : skipped ? "Sautée" : "Prévue") + (item.b("back") ? " · retour" : "")
        return HStack(spacing: 12) {
            RPText(title: tripDay(item.s("at")), detail: text, tint: state == "confirmed" ? Theme.ok : Theme.muted)
            RPSmall(title: skipped ? "Remettre" : "Sauter") { act(trip.s("id"), skipped ? "unskip" : "skip", item.s("id")) }.disabled(busy)
        }.padding(.vertical, 11)
    }
}

/// Nouveau trajet récurrent : trajet, jours, heure et retour.
struct NewTripForm: View {
    let onSaved: () -> Void
    @State private var label = "Travail"
    @State private var pickup: Place?
    @State private var dropoff: Place?
    @State private var days: Set<Int> = [1, 2, 4, 5]
    @State private var time = NewTripForm.at(7, 30)
    @State private var back = false
    @State private var backTime = NewTripForm.at(18, 0)
    @State private var price = false
    @State private var error = ""

    private static func at(_ hour: Int, _ minute: Int) -> Date {
        var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "Europe/Paris") ?? .current
        return c.date(bySettingHour: hour, minute: minute, second: 0, of: Date()) ?? Date()
    }
    private var rides: Int { days.count * (back ? 2 : 1) }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            RPSegment(options: [("Travail", "Travail", ""), ("École", "École", ""), ("Loisirs", "Loisirs", ""), ("Autre", "Autre", "")], value: $label)
            RPRoute(pickup: $pickup, dropoff: $dropoff) { error = $0 }
            RPTitle(text: "Quels jours ?")
            HStack(spacing: 7) { ForEach(weekDays, id: \.0) { day in dayButton(day) } }
            RPTitle(text: "À quelle heure ?")
            RPHour(date: $time)
            RPBox {
                HStack(spacing: 12) {
                    Image(systemName: "arrow.left.arrow.right").font(.system(size: 17)).foregroundColor(.white)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Ajouter le retour").font(.system(size: 15.5, weight: .bold)).foregroundColor(.white)
                        Text("Même trajet dans l’autre sens").font(.system(size: 13)).foregroundColor(Theme.muted)
                    }
                    Spacer(minLength: 4)
                    if back {
                        DatePicker("", selection: $backTime, displayedComponents: .hourAndMinute).labelsHidden().colorScheme(.dark)
                            .environment(\.locale, Locale(identifier: "fr_FR")).environment(\.timeZone, TimeZone(identifier: "Europe/Paris") ?? .current)
                    }
                    RPSwitch(on: back, label: "Ajouter le retour") { back.toggle() }
                }.padding(.vertical, 12)
            }
            Label("\(days.count) jour\(days.count > 1 ? "s" : "") par semaine · \(rides) course\(rides > 1 ? "s" : "")", systemImage: "repeat").font(.system(size: 14)).foregroundColor(Theme.muted)
            ErrorText(message: error)
            RPButton(title: "Voir le prix") { check() }
        }
        .sheet(isPresented: $price) {
            if let p = pickup, let d = dropoff {
                PriceSheet(pickup: p, dropoff: d, summary: "Prix d’une course. \(rides) course\(rides > 1 ? "s" : "") par semaine, vous pouvez arrêter quand vous voulez.", confirm: "Enregistrer ce trajet") { vehicle, payment, total in
                    try await save(p, d, vehicle, payment, total)
                }
            }
        }
    }

    private func dayButton(_ day: (Int, String, String)) -> some View {
        let on = days.contains(day.0)
        return Button { if on { days.remove(day.0) } else { days.insert(day.0) } } label: {
            Text(day.1).font(.system(size: 16, weight: .bold)).foregroundColor(on ? .black : Theme.muted).frame(maxWidth: .infinity, minHeight: 48)
                .background(RoundedRectangle(cornerRadius: 15).fill(on ? Color.white : Theme.card)).overlay(RoundedRectangle(cornerRadius: 15).stroke(on ? Color.clear : Color(sd: 0x2F2F33), lineWidth: 1))
        }.buttonStyle(TapStyle()).accessibilityLabel(day.2)
    }

    private func check() {
        if pickup == nil || dropoff == nil { error = "Choisissez le départ et l’arrivée." }
        else if days.isEmpty { error = "Choisissez au moins un jour." }
        else if back && webFormat(backTime, "HH:mm") <= webFormat(time, "HH:mm") { error = "L’heure du retour doit être après celle de l’aller." }
        else { error = ""; price = true }
    }

    private func save(_ p: Place, _ d: Place, _ vehicle: String, _ payment: String, _ total: Double) async throws {
        var body: JSON = [
            "kind": "recurring", "label": label, "weekdays": Array(days), "localTime": webFormat(time, "HH:mm"), "pickupAddress": p.address, "dropoffAddress": d.address,
            "pickup": ["lat": p.lat, "lng": p.lng], "dropoff": ["lat": d.lat, "lng": d.lng], "vehicleType": vehicle, "paymentMethod": payment, "estimatedPrice": total,
        ]
        if back { body["returnTime"] = webFormat(backTime, "HH:mm") }
        _ = try await NativeAPI.shared.call("POST", "/riders/me/scheduled-requests", body: body)
        onSaved()
    }
}

// MARK: - Menu passager

struct WebRiderMenuView: View {
    @EnvironmentObject var session: Session
    @State private var user: JSON?
    @State private var error = ""
    @State private var confirmSignOut = false
    @State private var due = 0.0
    @State private var push: String?
    @State private var taps = 0
    @State private var lastTap = Date.distantPast
    @State private var logsOpen = false

    var body: some View {
        let u = user ?? session.user
        return WebScreen(rider: true, links: AnyView(Group {
            NavigationLink(destination: RiderAccountView(), tag: "account", selection: $push) { EmptyView() }
            NavigationLink(destination: BecomeDriverView(), tag: "become", selection: $push) { EmptyView() }
            NavigationLink(destination: SupportView(), tag: "support", selection: $push) { EmptyView() }
            NavigationLink(destination: PrivacyView(), tag: "privacy", selection: $push) { EmptyView() }
            NavigationLink(destination: RiderRidesView(), tag: "rides", selection: $push) { EmptyView() }
            NavigationLink(destination: RiderWalletView(), tag: "wallet", selection: $push) { EmptyView() }
            NavigationLink(destination: DebtsView(), tag: "debts", selection: $push) { EmptyView() }
        })) {
            Button { push = "account" } label: {
                HStack(spacing: 14) {
                    WebAvatar(name: u.s("name"), url: u.s("avatar"))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(u.s("name", "Mon compte")).font(.system(size: 18, weight: .bold)).foregroundColor(.white).lineLimit(1)
                        Text("Voir et modifier mon profil").font(.system(size: 13)).foregroundColor(WebTheme.grey).lineLimit(1)
                    }
                    Spacer()
                    HStack(spacing: 6) {
                        Image(systemName: "star.fill").font(.system(size: 12))
                        Text(String(format: "%.2f", u.o("rating").d("average", 5)).replacingOccurrences(of: ".", with: ",")).font(.system(size: 13, weight: .bold))
                    }
                    .foregroundColor(.white).padding(.horizontal, 12).padding(.vertical, 6)
                    .background(Capsule().fill(Color(sd: 0xFFFFFF, alpha: 0.12)))
                }
                .padding(16).frame(minHeight: 94)
                .background(Color(sd: 0x141416, alpha: 0.7))
                .clipShape(RoundedRectangle(cornerRadius: 20))
                .overlay(RoundedRectangle(cornerRadius: 20).stroke(WebTheme.cardLine, lineWidth: 1))
                .contentShape(Rectangle())
            }.buttonStyle(TapStyle())
            if session.canDrive { WebButton(title: "Passer en mode Chauffeur", icon: "arrow.left.arrow.right") { session.setDriverMode(true) } }
            // 5 appuis rapides : journal de l'app.
            Text("MON ESPACE").font(.system(size: 13, weight: .semibold)).tracking(1.3).foregroundColor(.white).padding(.top, 10)
                .onTapGesture {
                    let now = Date()
                    taps = now.timeIntervalSince(lastTap) < 1.2 ? taps + 1 : 1
                    lastTap = now
                    if taps >= 5 { taps = 0; logsOpen = true }
                }
                .sheet(isPresented: $logsOpen) { AppLogView() }
            ErrorText(message: error)
            // L’administration n’est accessible que depuis un navigateur (jamais dans l’appli).
            VStack(spacing: 10) {
                if user != nil && !session.canDrive && u.s("role") != "driver" {
                    MenuCard("car", "Devenir chauffeur", "Rejoindre StrasDrive", highlighted: true) { push = "become" }
                }
                MenuCard("clock.arrow.circlepath", "Mes courses", "Historique et reçus") { push = "rides" }
                MenuCard("creditcard", "Portefeuille", "Cartes et paiements") { push = "wallet" }
                // Visible seulement quand il y a quelque chose à payer.
                if due > 0 { MenuCard("exclamationmark.circle", "Solde à régulariser", "\(euro(due)) à payer", danger: true) { push = "debts" } }
                MenuCard("questionmark.circle", "Assistance", "Une question, un problème") { push = "support" }
                MenuCard("lock.shield", "Mes données", "Autorisations, téléchargement, suppression") { push = "privacy" }
                MenuCard("doc.text", "Conditions d’utilisation", "Règles, prix et annulation") { web("terms") }
                MenuCard("building.columns", "Mentions légales", "Informations sur StrasDrive") { web("mentions-legales") }
            }
            HStack {
                Spacer()
                Button { confirmSignOut = true } label: {
                    HStack(spacing: 10) {
                        Image(systemName: "rectangle.portrait.and.arrow.right").font(.system(size: 15))
                        Text("Se déconnecter").font(.system(size: 15, weight: .medium))
                    }
                    .foregroundColor(Color(sd: 0xFF5C5C)).padding(.horizontal, 36).padding(.vertical, 14)
                    .background(Capsule().fill(Color(sd: 0xFF5C5C, alpha: 0.10)))
                    .overlay(Capsule().stroke(Color(sd: 0xFF5C5C, alpha: 0.35), lineWidth: 1))
                }.buttonStyle(TapStyle())
                Spacer()
            }.padding(.top, 18)
        }
        // Relu à chaque retour sur le menu : nom, photo et note à jour.
        .task(id: push) {
            guard push == nil else { return }
            if let res = try? await NativeAPI.shared.call("GET", "/riders/me/debts") { due = res.a("debts").reduce(0.0) { $0 + $1.d("dueCents") } / 100 }
            do { user = try await NativeAPI.shared.call("GET", "/users/me?view=rider").o("user"); error = "" } catch { if user == nil { self.error = error.localizedDescription } }
        }
        .alert(isPresented: $confirmSignOut) {
            Alert(title: Text("Se déconnecter ?"), primaryButton: .destructive(Text("Se déconnecter")) { session.signOut() }, secondaryButton: .cancel(Text("Annuler")))
        }
    }

    private func web(_ page: String) { AppPage.open("https://strasdrive.fr/\(page)") }
}

/// Profil du client : photo, nom, téléphone et e-mail.
struct RiderAccountView: View {
    @EnvironmentObject var session: Session
    @State private var user: JSON?
    @State private var editing = false
    @State private var name = ""
    @State private var phone = ""
    @State private var email = ""
    @State private var saving = false
    @State private var error = ""
    @State private var pickPhoto = false
    @State private var uploading = false

    var body: some View {
        Screen("Mon profil") {
            ErrorText(message: error)
            if let u = user { profileCard(u) } else if error.isEmpty { ProgressView().frame(maxWidth: .infinity) }
        }
        .task {
            do { user = try await NativeAPI.shared.call("GET", "/users/me?view=rider").o("user") } catch { self.error = error.localizedDescription }
        }
        .sheet(isPresented: $pickPhoto) {
            PhotoPicker { data in
                pickPhoto = false
                if let image = UIImage(data: data) { upload(image) }
            }
        }
    }

    private func upload(_ image: UIImage) {
        uploading = true; error = ""
        let side = min(image.size.width, image.size.height)
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: 256, height: 256))
        let square = renderer.image { ctx in
            UIColor.white.setFill(); ctx.fill(CGRect(x: 0, y: 0, width: 256, height: 256))
            let scale = 256 / side
            image.draw(in: CGRect(x: -(image.size.width - side) / 2 * scale, y: -(image.size.height - side) / 2 * scale, width: image.size.width * scale, height: image.size.height * scale))
        }
        guard let data = square.jpegData(compressionQuality: 0.82) else { uploading = false; return }
        Task {
            do {
                let res = try await NativeAPI.shared.call("POST", "/users/me/avatar", body: ["avatar": "data:image/jpeg;base64," + data.base64EncodedString()])
                user?["avatar"] = res.s("avatar")
                await session.refreshUser()
            } catch { self.error = error.localizedDescription }
            uploading = false
        }
    }

    private func profileCard(_ u: JSON) -> some View {
        WebCard {
            HStack(spacing: 14) {
                Button { pickPhoto = true } label: {
                    ZStack(alignment: .bottomTrailing) {
                        WebAvatar(name: u.s("name"), url: u.s("avatar"), size: 58)
                        Group {
                            if uploading { ProgressView().tint(.black).scaleEffect(CGFloat(0.6)) } else { Image(systemName: "camera.fill").font(.system(size: 10)).foregroundColor(.black) }
                        }
                        .frame(width: 22, height: 22).background(Circle().fill(WebTheme.accent)).overlay(Circle().stroke(Theme.card, lineWidth: 2))
                    }
                }.buttonStyle(TapStyle())
                VStack(alignment: .leading, spacing: 4) {
                    Text(u.s("name")).font(.system(size: 19.2, weight: .bold)).foregroundColor(.white)
                    HStack(spacing: 12) {
                        Text("@\(u.s("username"))")
                        Text("★ \(String(format: "%.2f", u.o("rating").d("average", 5)).replacingOccurrences(of: ".", with: ",")) · \(u.o("rating").i("count") > 0 ? "\(u.o("rating").i("count")) avis" : "Nouveau")")
                    }.font(.system(size: 12)).foregroundColor(WebTheme.slate)
                }
                Spacer()
                if !editing {
                    WebButton(title: "Modifier", icon: "pencil", full: false) { name = u.s("name"); phone = u.s("phone"); email = u.s("email"); editing = true }
                } else {
                    WebButton(title: "Enregistrer", icon: "checkmark", primary: true, full: false, busy: saving) { save(u) }
                }
            }
            VStack(alignment: .leading, spacing: 16) {
                row("Nom complet", u.s("name")) { Field(title: "", text: $name) }
                row("Téléphone", u.s("phone")) { Field(title: "", text: $phone, keyboard: .phonePad) }
                row("E-mail", u.s("email")) { Field(title: "", text: $email, keyboard: .emailAddress) }
                VStack(alignment: .leading, spacing: 4) {
                    Text("MEMBRE DEPUIS").font(.system(size: 12, weight: .semibold)).tracking(0.6).foregroundColor(WebTheme.slate)
                    Text(webFormatIso(u.s("createdAt"), "MMMM yyyy")).font(.system(size: 13.6)).foregroundColor(.white)
                }
                if editing { Button("Annuler") { editing = false }.foregroundColor(WebTheme.slate) }
            }.padding(.top, 20)
        }
    }

    private func row<E: View>(_ label: String, _ value: String, @ViewBuilder _ edit: () -> E) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label.uppercased()).font(.system(size: 12, weight: .semibold)).tracking(0.6).foregroundColor(WebTheme.slate)
            if editing { edit() }
            else { Text(value.isEmpty ? "Non renseigné" : value).font(.system(size: 13.6)).foregroundColor(value.isEmpty ? WebTheme.slate : .white) }
        }
    }

    private func save(_ u: JSON) {
        saving = true; error = ""
        Task {
            do {
                let res = try await NativeAPI.shared.call("PATCH", "/users/me?view=rider", body: ["name": name, "phone": phone, "email": email])
                if res.has("user") { user = res.o("user") } else { var copy = u; copy["name"] = name; copy["phone"] = phone; copy["email"] = email; user = copy }
                await session.refreshUser(); editing = false
            } catch { self.error = error.localizedDescription }
            saving = false
        }
    }
}
