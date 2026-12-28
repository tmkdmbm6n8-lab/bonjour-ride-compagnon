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

func webParseIso(_ iso: String) -> Date? { Formats.iso(iso) }

func webFormat(_ date: Date, _ pattern: String) -> String { Formats.text(date, pattern) }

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
struct SDShape: Shape, @unchecked Sendable {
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
    /// Espace entre les blocs.
    var gap: CGFloat = 16
    /// Liens de navigation invisibles : hors de la colonne, sinon chacun laisse un vide en haut de la page.
    let links: AnyView?
    let content: Content
    init(rider: Bool = false, gap: CGFloat = 16, links: AnyView? = nil, @ViewBuilder _ content: () -> Content) { self.rider = rider; self.gap = gap; self.links = links; self.content = content() }
    var body: some View {
        ZStack {
            (rider ? WebTheme.riderPage : WebTheme.page).ignoresSafeArea()
            if let links = links { ZStack { links }.frame(width: 0, height: 0) }
            ScrollView {
                VStack(alignment: .leading, spacing: gap) { content }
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
    @ObservedObject private var badge = MenuBadge.shared
    @ObservedObject private var inbox = RiderInbox.shared
    init(tabs: [SDTab], selected: Binding<Int>, rider: Bool) { self.tabs = tabs; _selected = selected; self.rider = rider }
    /// Pastille rouge : réponses de l'Inbox (client), réservations et flotte (chauffeur).
    private func count(_ i: Int) -> Int {
        if rider { return tabs[i].title == "Inbox" ? inbox.unread : 0 }
        return i == 1 ? badge.reservations : i == tabs.count - 1 ? badge.count : 0
    }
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
                            .overlay(Group { let n = count(i); if n > 0 { RedCount(count: n).offset(x: 13, y: -8) } }, alignment: .topTrailing)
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

private struct TabVisibleKey: EnvironmentKey { static let defaultValue = true }

extension EnvironmentValues {
    /// Faux dans un onglet caché : ses animations s'arrêtent, tout le téléphone reste disponible pour l'onglet ouvert.
    var tabVisible: Bool {
        get { self[TabVisibleKey.self] }
        set { self[TabVisibleKey.self] = newValue }
    }
}

/// Garde chaque onglet en vie (état et défilement conservés), comme le SDTabHost Android.
struct SDTabHost: View {
    let tabs: [SDTab]
    let rider: Bool
    let pages: [AnyView]
    @Binding var selected: Int
    /// Clavier ouvert : la barre lui laisse la place au lieu de monter au-dessus.
    @State private var typing = false
    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                ForEach(pages.indices, id: \.self) { i in
                    NavigationView { pages[i] }
                        .navigationViewStyle(StackNavigationViewStyle())
                        .environment(\.tabVisible, i == selected)
                        .opacity(i == selected ? 1 : 0)
                        .allowsHitTesting(i == selected)
                }
            }
            if !typing { SDTabBar(tabs: tabs, selected: $selected, rider: rider) }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in typing = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in typing = false }
    }
}

// MARK: - Menu chauffeur

struct WebDriverMenuView: View {
    @EnvironmentObject var session: Session
    var onInbox: () -> Void = {}
    @State private var vehicle: JSON = [:]
    @State private var confirmSignOut = false
    @ObservedObject private var badge = MenuBadge.shared
    @State private var papers = ""
    @State private var push: String?
    @Environment(\.tabVisible) private var tabVisible
    @State private var taps = 0
    @State private var lastTap = Date.distantPast
    @State private var logsOpen = false

    var body: some View {
        // Menu entier au-dessus de la barre : aucune ligne coupée sur un iPhone courant.
        WebScreen(gap: 10, links: AnyView(Group {
            NavigationLink(destination: DriverProfileView(), tag: "profile", selection: $push) { EmptyView() }
            NavigationLink(destination: VehiclesView(), tag: "cars", selection: $push) { EmptyView() }
            NavigationLink(destination: GoldView(), tag: "gold", selection: $push) { EmptyView() }
            NavigationLink(destination: DocumentsView(), tag: "docs", selection: $push) { EmptyView() }
            NavigationLink(destination: FleetMemberView(), tag: "fleet", selection: $push) { EmptyView() }
            NavigationLink(destination: PayoutsView(), tag: "wallet", selection: $push) { EmptyView() }
            NavigationLink(destination: DriverPrefsView(), tag: "prefs", selection: $push) { EmptyView() }
            NavigationLink(destination: DriverSupportView(), tag: "support", selection: $push) { EmptyView() }
            NavigationLink(destination: SafetyView(), tag: "safety", selection: $push) { EmptyView() }
        })) {
            Button { push = "profile" } label: {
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
                .padding(.horizontal, 16).padding(.vertical, 10).frame(minHeight: 76)
                .background(Color(sd: 0x141416, alpha: 0.7))
                .clipShape(RoundedRectangle(cornerRadius: 20))
                .overlay(RoundedRectangle(cornerRadius: 20).stroke(WebTheme.cardLine, lineWidth: 1))
            }.buttonStyle(TapStyle())

            WebButton(title: "Passer en mode Passager", icon: "arrow.left.arrow.right") { session.setDriverMode(false) }
            // 5 appuis rapides : journal de l'app (comme avant).
            Text("ESPACE DE CONDUITE").font(.system(size: 13, weight: .semibold)).tracking(1.3).foregroundColor(.white).padding(.top, 2)
                .onTapGesture {
                    let now = Date()
                    taps = now.timeIntervalSince(lastTap) < 1.2 ? taps + 1 : 1
                    lastTap = now
                    if taps >= 5 { taps = 0; logsOpen = true }
                }
                .sheet(isPresented: $logsOpen) { AppLogView() }
            VStack(spacing: 7) {
                MenuCard("crown", "StrasDrive Gold", "Gérer mon abonnement") { push = "gold" }
                MenuCard("creditcard", "Portefeuille & Virements", "Solde et retraits automatiques") { push = "wallet" }
                MenuCard("slider.horizontal.3", "Préférences de course", "Espèces, note minimum") { push = "prefs" }
                if ["invited", "driver"].contains(badge.role) { MenuCard("person.2", "Flotte", badge.role == "invited" ? "\(badge.name) vous invite" : "Véhicules, documents et gérant", count: badge.count) { push = "fleet" } }
                // Membre d'une flotte : véhicules et documents sont dans la page Flotte.
                if badge.role != "driver" {
                    MenuCard("car", "Véhicules", vehicle.s("model").isEmpty ? "Votre voiture" : "\(vehicle.s("make")) \(vehicle.s("model"))") { push = "cars" }
                    MenuCard("doc.text", "Documents", papers.isEmpty ? "Vos papiers et leurs dates" : papers) { push = "docs" }
                }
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
                    .padding(.horizontal, 36).padding(.vertical, 11)
                    .background(Capsule().fill(Color(sd: 0xFF5C5C, alpha: 0.10)))
                    .overlay(Capsule().stroke(Color(sd: 0xFF5C5C, alpha: 0.35), lineWidth: 1))
                }.buttonStyle(TapStyle())
                Spacer()
            }.padding(.top, 2)
        }
        // Onglet quitté : au retour, c'est toujours le menu lui-même.
        .onChange(of: tabVisible) { if !$0 { push = nil } }
        .alert(isPresented: $confirmSignOut) {
            Alert(title: Text("Se déconnecter ?"), primaryButton: .destructive(Text("Se déconnecter")) { session.signOut() }, secondaryButton: .cancel(Text("Annuler")))
        }
        // Relu à chaque retour sur le menu : invitation, documents, voiture.
        .task(id: push) {
            guard push == nil else { return }
            await reload()
        }
        .onSaved("/drivers/me/vehicle", "/drivers/me/documents", "/fleet") { _ in Task { await reload() } }
    }

    private func reload() async {
        await badge.refresh()
        if let docs = try? await NativeAPI.shared.call("GET", "/drivers/me/documents") { papers = docs.o("page").s("summary") }
        if let res = try? await NativeAPI.shared.call("GET", "/drivers/me") { vehicle = res.o("driver").o("vehicle") }
    }
}

/// Invitation de flotte ou document refusé : nombre rouge sur l'onglet Menu et sur la ligne Flotte.
final class MenuBadge: ObservableObject {
    static let shared = MenuBadge()
    @Published var role = ""
    @Published var name = ""
    @Published var count = 0
    /// Réservations modifiées ou annulées par le client, pas encore vues : pastille sur « Réserv ».
    @Published var reservations = 0
    @MainActor func refresh() async {
        guard let res = try? await NativeAPI.shared.call("GET", "/drivers/me/fleet") else { return }
        role = res.s("role"); name = res.s("name"); count = res.i("count")
    }
}

struct RedCount: View {
    let count: Int
    var body: some View { Text("\(count)").font(.system(size: 12, weight: .bold)).foregroundColor(.white).padding(.horizontal, 6).frame(minWidth: 21, minHeight: 21).background(Capsule().fill(Color(sd: 0xFF3B30))) }
}

/// Une option par ligne : icône, titre, explication (menus chauffeur et client).
struct MenuCard: View {
    let icon: String, title: String, subtitle: String, highlighted: Bool, danger: Bool, count: Int
    let action: () -> Void
    init(_ icon: String, _ title: String, _ subtitle: String, highlighted: Bool = false, danger: Bool = false, count: Int = 0, _ action: @escaping () -> Void) {
        self.count = count; self.icon = icon; self.title = title; self.subtitle = subtitle; self.highlighted = highlighted; self.danger = danger; self.action = action
    }
    var body: some View {
        Button(action: action) {
            HStack(spacing: 14) {
                Image(systemName: icon).font(.system(size: 17)).foregroundColor(highlighted ? .black : .white)
                    .frame(width: 38, height: 38)
                    .background(RoundedRectangle(cornerRadius: 12).fill(highlighted ? Color.white : Color.white.opacity(0.11)))
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).font(.system(size: 16, weight: .semibold)).foregroundColor(.white).multilineTextAlignment(.leading)
                    Text(subtitle).font(.system(size: 13, weight: danger ? .semibold : .regular)).foregroundColor(danger ? Theme.danger : WebTheme.grey).multilineTextAlignment(.leading)
                }
                Spacer(minLength: 8)
                if count > 0 { RedCount(count: count) }
                Image(systemName: "chevron.right").font(.system(size: 14, weight: .semibold)).foregroundColor(highlighted ? .white : WebTheme.grey)
            }
            .padding(.horizontal, 14).padding(.vertical, 7).frame(minHeight: 56)
            .background(WebTheme.card)
            .clipShape(RoundedRectangle(cornerRadius: 18))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(highlighted ? Color.white.opacity(0.6) : WebTheme.cardLine, lineWidth: 1))
            .contentShape(Rectangle())
        }.buttonStyle(TapStyle())
    }
}

// MARK: - Revenus

struct WebEarningsView: View {
    @State private var period = "day"
    @State private var day = WebEarningsView.parisDay()
    @State private var view = String(WebEarningsView.parisDay().prefix(7))
    @State private var open = false
    @State private var editing = false
    @State private var main: JSON?
    @State private var years: [String: JSON] = [:]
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

    private static func date(_ day: String) -> Date {
        let f = DateFormatter(); f.timeZone = TimeZone(identifier: "Europe/Paris"); f.dateFormat = "yyyy-MM-dd HH:mm"
        return f.date(from: day + " 12:00") ?? Date()
    }
    private static func text(_ day: String, _ pattern: String) -> String { webFormat(date(day), pattern) }
    private static func upper(_ s: String) -> String { s.prefix(1).uppercased() + s.dropFirst() }
    private static func weekday(_ day: String) -> Int {
        var cal = Calendar(identifier: .gregorian); cal.timeZone = TimeZone(identifier: "Europe/Paris") ?? .current
        return (cal.component(.weekday, from: date(day)) + 5) % 7
    }
    private static func monday(_ day: String) -> String { parisDay(-weekday(day), from: day) }
    private static func month(_ view: String, _ n: Int) -> String {
        let y = Int(view.prefix(4)) ?? 2026, m = (Int(view.suffix(2)) ?? 1) - 1 + n
        return String(format: "%04d-%02d", y + Int(floor(Double(m) / 12)), ((m % 12) + 12) % 12 + 1)
    }
    private static func range(_ period: String, _ day: String) -> (String, String) {
        if period == "week" { let m = monday(day); return (m, parisDay(7, from: m)) }
        if period == "month" { return (String(day.prefix(7)) + "-01", month(String(day.prefix(7)), 1) + "-01") }
        return (day, parisDay(1, from: day))
    }
    /// Une ligne par jour : [gain, courses, secondes en ligne].
    private static func sum(_ days: JSON, _ from: String, _ to: String) -> (total: Double, trips: Int, seconds: Double) {
        var total = 0.0, trips = 0.0, seconds = 0.0
        for (day, value) in days where day >= from && day < to {
            guard let row = value as? [Any], row.count > 2 else { continue }
            total += (row[0] as? NSNumber)?.doubleValue ?? 0; trips += (row[1] as? NSNumber)?.doubleValue ?? 0; seconds += (row[2] as? NSNumber)?.doubleValue ?? 0
        }
        return (total, Int(trips), seconds)
    }
    private static func round(_ value: Double) -> String { let s = euro(value.rounded()); return s.replacingOccurrences(of: ",00", with: "") }
    private static func weekText(_ start: String) -> String {
        let end = parisDay(6, from: start)
        return text(start, start.prefix(7) == end.prefix(7) ? "d" : "d MMM") + " – " + text(end, "d MMM")
    }

    var body: some View {
        WebScreen(links: AnyView(Group {
            NavigationLink(destination: PayoutsView(), tag: "wallet", selection: $push) { EmptyView() }
            NavigationLink(destination: DriverTripsView(), tag: "trips", selection: $push) { EmptyView() }
        })) {
            HStack {
                WebTitle(text: "Revenus")
                Spacer()
                Button { editing = true } label: {
                    HStack(spacing: 7) { Image(systemName: "pencil").font(.system(size: 14, weight: .semibold)); Text("Objectif").font(.system(size: 14, weight: .bold)) }
                        .foregroundColor(.white).padding(.horizontal, 14).frame(height: 42).background(Capsule().fill(Theme.raised)).overlay(Capsule().stroke(Color(sd: 0x2F2F33), lineWidth: 1))
                }.buttonStyle(TapStyle()).disabled(main == nil)
            }
            ErrorText(message: error)
            if let d = main { content(d) }
            else if !error.isEmpty { WebButton(title: "Réessayer", full: false) { Task { await load() } } }
            else { ProgressView().frame(maxWidth: .infinity) }
        }
        .task(id: String(view.prefix(4))) {
            while !Task.isCancelled { await load(); try? await Task.sleep(nanoseconds: 30_000_000_000) }
        }
        .onSaved("/drivers/me/payouts", "/drivers/me/preferences", "/rides/") { _ in Task { await load() } }
        .sheet(isPresented: $editing) { if let d = main { RevenueGoals(goals: d.o("goals")) { goals in main?["goals"] = goals; editing = false } } }
    }

    private func load() async {
        let year = String(view.prefix(4))
        do {
            let res = try await NativeAPI.shared.call("GET", "/drivers/me/revenue?year=\(year)")
            years[year] = res; error = ""
            // Le total choisi reste affiché pendant qu'on feuillette une autre année.
            if main == nil || year == day.prefix(4) { main = res }
        } catch { self.error = error.localizedDescription }
    }

    private func tab(_ key: String, _ title: String) -> some View {
        let on = period == key
        return Button {
            withAnimation(.easeOut(duration: 0.18)) {
                if open && on { open = false; return }
                if !on { period = key; day = WebEarningsView.parisDay(); view = String(day.prefix(7)) }
                open = true
            }
        } label: {
            Text(title).font(.system(size: 14.5, weight: .semibold)).foregroundColor(on ? .white : Theme.muted).lineLimit(1).minimumScaleFactor(0.8)
                .frame(maxWidth: .infinity, minHeight: 42).background(Capsule().fill(on ? Color(sd: 0x2A2A2E) : Color.clear)).contentShape(Rectangle())
        }.buttonStyle(TapStyle())
    }

    @ViewBuilder private func content(_ d: JSON) -> some View {
        let today = WebEarningsView.parisDay()
        let span = WebEarningsView.range(period, day)
        let now = span.0 <= today && today < span.1
        let sum = WebEarningsView.sum(d.o("days"), span.0, span.1)
        HStack(spacing: 0) {
            tab("day", period == "day" && !now ? WebEarningsView.text(day, "d MMM") : "Aujourd’hui")
            tab("week", period == "week" && !now ? WebEarningsView.weekText(span.0) : "Semaine")
            tab("month", period == "month" && !now ? WebEarningsView.upper(WebEarningsView.text(day, "MMMM")) : "Mois")
        }
        .padding(4).background(Capsule().fill(Theme.card)).overlay(Capsule().stroke(Color(sd: 0x2F2F33), lineWidth: 1))
        Group {
            if open { picker(d, today) } else { ring(sum.total, d.o("goals").d(period, 100), now, title(now, span.0, today)) }
        }.frame(minHeight: ringArea)
        HStack(spacing: 10) {
            number(WebEarningsView.work(sum.seconds), "en ligne")
            number("\(sum.trips)", sum.trips > 1 ? "courses" : "course")
            number(sum.seconds >= 600 ? euro(sum.total / sum.seconds * 3600) : "—", "par heure")
        }
        Button { push = "wallet" } label: {
            HStack(spacing: 12) {
                Image(systemName: "wallet.pass").font(.system(size: 18)).foregroundColor(.white)
                RPText(title: "Solde", detail: "Virement lundi " + webFormatIso(d.s("nextPayoutAt"), "d"))
                Text(euro(d.d("balance"))).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white)
                Image(systemName: "chevron.right").font(.system(size: 14)).foregroundColor(Theme.muted)
            }.padding(.horizontal, 14).frame(minHeight: 66).background(box).contentShape(Rectangle())
        }.buttonStyle(TapStyle())
        if d.has("last") {
            let last = d.o("last")
            let sameDay = webFormatIso(last.s("at"), "yyyy-MM-dd") == today
            Button { push = "trips" } label: {
                VStack(alignment: .leading, spacing: 9) {
                    Text("Dernière course").font(.system(size: 13)).foregroundColor(Theme.muted)
                    HStack(spacing: 12) {
                        RPIcon(icon: last.b("cash") ? "banknote" : "creditcard")
                        RPText(title: last.s("title"), detail: webFormatIso(last.s("at"), sameDay ? "HH:mm" : "d MMM, HH:mm") + (last.i("minutes") > 0 ? " · \(last.i("minutes")) min" : "") + (last.b("cash") ? " · Espèces" : " · Carte"))
                        Text("+" + euro(last.d("earnings"))).font(.system(size: 15.5, weight: .bold)).foregroundColor(Theme.ok)
                    }
                }.padding(14).background(box).contentShape(Rectangle())
            }.buttonStyle(TapStyle())
        }
    }

    private var box: some View { RoundedRectangle(cornerRadius: 18).fill(Theme.card).overlay(RoundedRectangle(cornerRadius: 18).stroke(Color(sd: 0x2F2F33), lineWidth: 1)) }

    private func title(_ now: Bool, _ from: String, _ today: String) -> String {
        if period == "week" { return now ? "Cette semaine" : WebEarningsView.weekText(from) }
        if period == "month" { return WebEarningsView.upper(WebEarningsView.text(day, day.prefix(4) == today.prefix(4) ? "MMMM" : "MMMM yyyy")) }
        return now ? "Aujourd’hui" : WebEarningsView.upper(WebEarningsView.text(day, "EEEE d MMM"))
    }

    private func number(_ value: String, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(value).font(.system(size: 18, weight: .bold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.7)
            Text(label).font(.system(size: 13)).foregroundColor(Theme.muted)
        }.padding(14).frame(maxWidth: .infinity, alignment: .leading).background(RoundedRectangle(cornerRadius: 18).fill(Theme.raised).overlay(RoundedRectangle(cornerRadius: 18).stroke(Color(sd: 0x2F2F33), lineWidth: 1)))
    }

    /// L'anneau s'adapte à la hauteur du téléphone : la dernière course tient entière au-dessus de la barre.
    private var ringArea: CGFloat { min(284, max(226, UIScreen.main.bounds.height - 602)) }

    private func ring(_ total: Double, _ goal: Double, _ now: Bool, _ name: String) -> some View {
        let missing = goal - total
        return VStack(spacing: 14) {
            ZStack {
                Circle().stroke(Color(sd: 0x242428), lineWidth: 17)
                if total > 0 { Circle().trim(from: 0, to: CGFloat(min(1, total / max(1, goal)))).stroke(Color.white, style: StrokeStyle(lineWidth: 17, lineCap: .round)).rotationEffect(.degrees(-90)) }
                VStack(spacing: 3) {
                    Text(name).font(.system(size: 13)).foregroundColor(Theme.muted)
                    Text(total < 1000 ? euro(total) : WebEarningsView.round(total)).font(.system(size: 35, weight: .bold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.6)
                    Text("sur " + WebEarningsView.round(goal)).font(.system(size: 13)).foregroundColor(Theme.muted)
                }.padding(.horizontal, 22)
            }.frame(width: ringArea - 74, height: ringArea - 74).padding(8)
            message(missing, now).font(.system(size: 15)).foregroundColor(.white)
        }.frame(maxWidth: .infinity)
    }

    private func message(_ missing: Double, _ now: Bool) -> Text {
        if missing <= 0 { return Text("Objectif atteint").bold() }
        let amount = Text(euro(missing)).bold()
        if now { return Text("Encore ") + amount + Text(" pour votre objectif") }
        return Text("Il manquait ") + amount
    }

    // Le choix prend la place de l'anneau et se referme tout seul.
    private func choose(_ next: String) { withAnimation(.easeOut(duration: 0.18)) { day = next; view = String(next.prefix(7)); open = false }; Task { await load() } }

    private func arrows(_ title: String, _ last: Bool, _ back: @escaping () -> Void, _ next: @escaping () -> Void) -> some View {
        func round(_ icon: String, _ action: @escaping () -> Void) -> some View {
            Button(action: action) { Image(systemName: icon).font(.system(size: 14, weight: .semibold)).foregroundColor(.white).frame(width: 40, height: 40).background(Circle().fill(Color.white.opacity(0.08))) }.buttonStyle(TapStyle())
        }
        return HStack {
            round("chevron.left", back)
            Text(title).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white).frame(maxWidth: .infinity)
            round("chevron.right", next).disabled(last).opacity(last ? 0.35 : 1)
        }.padding(.bottom, 8)
    }

    @ViewBuilder private func picker(_ d: JSON, _ today: String) -> some View {
        let days = years[String(view.prefix(4))]?.o("days") ?? [:]
        let grey = Color(sd: 0x54545C)
        Group {
            if period == "week" {
                ScrollView(showsIndicators: false) {
                    VStack(spacing: 2) {
                        ForEach(0..<12, id: \.self) { i in
                            let start = WebEarningsView.parisDay(-7 * i, from: WebEarningsView.monday(today))
                            Button { choose(start) } label: {
                                HStack {
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(WebEarningsView.weekText(start)).font(.system(size: 15, weight: .bold)).foregroundColor(.white)
                                        if i < 2 { Text(i == 0 ? "Cette semaine" : "Semaine dernière").font(.system(size: 13)).foregroundColor(Color(sd: 0xC9CCD4)) }
                                    }
                                    Spacer()
                                    Text(euro(WebEarningsView.sum((years[String(today.prefix(4))] ?? d).o("days"), start, WebEarningsView.parisDay(7, from: start)).total)).font(.system(size: 15, weight: .bold)).foregroundColor(.white)
                                }.padding(.horizontal, 12).frame(minHeight: 54).background(RoundedRectangle(cornerRadius: 14).fill(WebEarningsView.monday(day) == start ? grey : Color.clear)).contentShape(Rectangle())
                            }.buttonStyle(TapStyle())
                        }
                    }
                }.frame(height: 288)
            } else if period == "month" {
                VStack(spacing: 6) {
                    arrows(String(view.prefix(4)), String(view.prefix(4)) >= String(today.prefix(4)), { view = WebEarningsView.month(view, -12) }, { view = WebEarningsView.month(view, 12) })
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 3), spacing: 6) {
                        ForEach(1..<13, id: \.self) { m in
                            let first = String(view.prefix(4)) + String(format: "-%02d-01", m)
                            let span = WebEarningsView.range("month", first)
                            let total = WebEarningsView.sum(days, span.0, span.1).total
                            Button { choose(first) } label: {
                                VStack(spacing: 1) {
                                    Text(["Janv.", "Févr.", "Mars", "Avr.", "Mai", "Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov.", "Déc."][m - 1]).font(.system(size: 15, weight: .bold)).foregroundColor(total > 0 ? .white : Color(sd: 0x8A8D96))
                                    if total > 0 { Text(WebEarningsView.round(total)).font(.system(size: 12)).foregroundColor(Color(sd: 0xC9CCD4)) }
                                }.frame(maxWidth: .infinity, minHeight: 54).background(RoundedRectangle(cornerRadius: 14).fill(day.prefix(7) == first.prefix(7) ? grey : Color.clear)).contentShape(Rectangle())
                            }.buttonStyle(TapStyle()).disabled(first > today)
                        }
                    }
                }
            } else {
                let first = view + "-01"
                let shift = WebEarningsView.weekday(first)
                let count = Calendar(identifier: .gregorian).range(of: .day, in: .month, for: WebEarningsView.date(first))?.count ?? 30
                VStack(spacing: 4) {
                    arrows(WebEarningsView.upper(WebEarningsView.text(first, "MMMM yyyy")), view >= String(today.prefix(7)), { view = WebEarningsView.month(view, -1) }, { view = WebEarningsView.month(view, 1) })
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 3), count: 7), spacing: 3) {
                        ForEach(0..<7, id: \.self) { i in Text(["L", "M", "M", "J", "V", "S", "D"][i]).font(.system(size: 12)).foregroundColor(Theme.muted) }
                        ForEach(100..<(100 + shift), id: \.self) { _ in Color.clear.frame(height: 38) }
                        ForEach(201..<(201 + count), id: \.self) { n in
                            let value = view + String(format: "-%02d", n - 200)
                            let rode = ((days[value] as? [Any])?.dropFirst().first as? NSNumber)?.intValue ?? 0 > 0
                            Button { choose(value) } label: {
                                VStack(spacing: 3) {
                                    Text("\(n - 200)").font(.system(size: 14, weight: .bold)).foregroundColor(.white)
                                    Circle().fill(rode ? Color.white : Color.clear).frame(width: 5, height: 5)
                                }.frame(maxWidth: .infinity, minHeight: 38).background(RoundedRectangle(cornerRadius: 11).fill(value == day ? grey : Color.clear)).opacity(value > today ? 0.4 : 1).contentShape(Rectangle())
                            }.buttonStyle(TapStyle()).disabled(value > today)
                        }
                    }
                }
            }
        }
        .padding(14).frame(maxWidth: .infinity, minHeight: 316).background(RoundedRectangle(cornerRadius: 22).fill(Color(sd: 0x2A2A2E)))
    }
}

/// Objectifs par jour, par semaine et par mois.
private struct RevenueGoals: View {
    let onSaved: (JSON) -> Void
    @Environment(\.presentationMode) private var presentation
    @State private var values: [String: String]
    @State private var busy = false
    @State private var error = ""
    init(goals: JSON, onSaved: @escaping (JSON) -> Void) {
        self.onSaved = onSaved
        _values = State(initialValue: ["day": "\(goals.i("day"))", "week": "\(goals.i("week"))", "month": "\(goals.i("month"))"])
    }
    var body: some View {
        ZStack {
            Theme.card.ignoresSafeArea()
            VStack(spacing: 12) {
                HStack { Text("Vos objectifs").font(.system(size: 21, weight: .bold)).foregroundColor(.white); Spacer(); CloseX { presentation.wrappedValue.dismiss() } }
                ForEach([("day", "Par jour"), ("week", "Par semaine"), ("month", "Par mois")], id: \.0) { key, label in
                    HStack {
                        Text(label).font(.system(size: 15)).foregroundColor(.white)
                        Spacer()
                        TextField("0", text: Binding(get: { values[key] ?? "" }, set: { values[key] = String($0.filter { $0.isNumber }.prefix(5)) }))
                            .keyboardType(.numberPad).multilineTextAlignment(.trailing).font(.system(size: 20, weight: .bold)).foregroundColor(.white).frame(width: 110)
                        Text("€").font(.system(size: 16, weight: .bold)).foregroundColor(.white)
                    }.padding(.horizontal, 14).frame(minHeight: 56).background(RoundedRectangle(cornerRadius: 16).fill(Theme.raised))
                }
                ErrorText(message: error)
                RPButton(title: "Enregistrer", busy: busy, action: save)
                Spacer()
            }.padding(18)
        }.preferredColorScheme(.dark)
    }
    private func save() {
        busy = true; error = ""
        let goals: JSON = values.mapValues { Int($0) ?? 0 }
        Task {
            do { onSaved(try await NativeAPI.shared.call("PATCH", "/drivers/me/revenue", body: ["goals": goals]).o("goals")) }
            catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

// MARK: - Mes courses

struct DriverTripsView: View {
    @State private var month = String(WebEarningsView.parisDay().prefix(7))
    @State private var filter = "all"
    @State private var trips: [JSON]?
    @State private var error = ""
    @State private var picking = false
    @State private var opened: JSON?

    private var months: [String] {
        let today = WebEarningsView.parisDay()
        let y = Int(today.prefix(4)) ?? 2026, m = Int(today.dropFirst(5).prefix(2)) ?? 1
        return (0..<12).map { i in let n = y * 12 + m - 1 - i; return String(format: "%04d-%02d", n / 12, n % 12 + 1) }
    }
    private func name(_ month: String) -> String { let s = webFormatIso(month + "-15T12:00:00Z", "MMMM yyyy"); return s.prefix(1).uppercased() + s.dropFirst() }
    private func when(_ iso: String) -> String {
        let day = webFormatIso(iso, "yyyy-MM-dd"), hour = webFormatIso(iso, "HH:mm")
        if day == WebEarningsView.parisDay() { return "Aujourd’hui, " + hour }
        if day == WebEarningsView.parisDay(-1) { return "Hier, " + hour }
        let s = webFormatIso(iso, day > WebEarningsView.parisDay(-7) ? "EEEE" : "EEE d MMM")
        return s.prefix(1).uppercased() + s.dropFirst() + ", " + hour
    }

    var body: some View {
        Screen("Mes courses") {
            HStack(spacing: 10) {
                RPButton(title: name(month), icon: "calendar", white: false, height: 44) { withAnimation { picking.toggle() } }
                RPButton(title: ["completed": "Terminées", "cancelled": "Annulées"][filter] ?? "Toutes", white: false, height: 44) {
                    filter = filter == "all" ? "completed" : (filter == "completed" ? "cancelled" : "all")
                }.frame(width: 118)
            }
            if picking {
                RPBox {
                    ForEach(Array(months.enumerated()), id: \.offset) { i, value in
                        if i > 0 { RPLine() }
                        Button { month = value; withAnimation { picking = false } } label: {
                            HStack { Text(name(value)).font(.system(size: 15, weight: .bold)); Spacer(); if value == month { Image(systemName: "checkmark") } }.foregroundColor(.white).frame(minHeight: 48).contentShape(Rectangle())
                        }.buttonStyle(TapStyle())
                    }
                }
            }
            ErrorText(message: error)
            if trips == nil && error.isEmpty { ProgressView().frame(maxWidth: .infinity) }
            if trips?.isEmpty == true { RPHero(icon: "car", title: "Aucune course", text: "Rien pour \(name(month).lowercased()).") { EmptyView() } }
            ForEach(Array((trips ?? []).enumerated()), id: \.offset) { _, trip in
                Button { opened = trip } label: {
                    HStack(spacing: 14) {
                        TripShape(shape: trip["shape"]).frame(width: 86, height: 86).clipShape(RoundedRectangle(cornerRadius: 16))
                        VStack(alignment: .leading, spacing: 2) {
                            Text(when(trip.s("at"))).font(.system(size: 13)).foregroundColor(Theme.muted)
                            Text(trip.s("from")).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white).lineLimit(1)
                            Text(trip.s("to")).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white).lineLimit(1)
                        }
                        Spacer(minLength: 0)
                        VStack(alignment: .trailing, spacing: 8) {
                            if trip.s("status") == "completed" { Text("+" + euro(trip.d("earnings") + trip.d("tip"))).font(.system(size: 15.5, weight: .bold)).foregroundColor(Theme.ok) }
                            else { Text("Annulée").font(.system(size: 15, weight: .bold)).foregroundColor(Theme.muted) }
                            Image(systemName: trip.b("cash") ? "banknote" : "creditcard").font(.system(size: 14)).foregroundColor(Theme.muted)
                        }
                    }.padding(12).background(RoundedRectangle(cornerRadius: 18).fill(Theme.card)).overlay(RoundedRectangle(cornerRadius: 18).stroke(Color(sd: 0x2F2F33), lineWidth: 1)).contentShape(Rectangle())
                }.buttonStyle(TapStyle())
            }
        }
        .task(id: month + filter) {
            trips = nil
            do { trips = try await NativeAPI.shared.call("GET", "/drivers/me/trips?month=\(month)&status=\(filter)").a("trips"); error = "" }
            catch { if !Task.isCancelled { self.error = error.localizedDescription } }
        }
        .sheet(item: Binding(get: { opened.map { IdentifiedJSON(json: $0) } }, set: { opened = $0?.json })) { DriverTripDetail(trip: $0.json) }
    }
}

/// Le trajet en petit : sa forme seulement, sur un fond dessiné.
struct TripShape: View {
    let shape: Any?
    private var points: [(CGFloat, CGFloat)] {
        ((shape as? [Any]) ?? []).compactMap { item in
            guard let p = item as? [Any], p.count > 1, let x = (p[0] as? NSNumber)?.doubleValue, let y = (p[1] as? NSNumber)?.doubleValue else { return nil }
            return (CGFloat(x), CGFloat(y))
        }
    }
    var body: some View {
        GeometryReader { g in
            let side = min(g.size.width, g.size.height), left = (g.size.width - side) / 2
            let road = Path { p in
                for (a, b) in [(0.16, 0.30), (0.74, 0.66), (-0.5, -0.35), (1.35, 1.25)] as [(CGFloat, CGFloat)] {
                    p.move(to: CGPoint(x: left + a * side, y: -5)); p.addLine(to: CGPoint(x: left + b * side, y: g.size.height + 5))
                }
                for (a, b) in [(0.38, 0.22), (0.82, 0.68)] as [(CGFloat, CGFloat)] {
                    p.move(to: CGPoint(x: -5, y: a * g.size.height)); p.addLine(to: CGPoint(x: g.size.width + 5, y: b * g.size.height))
                }
            }
            let line = Path { p in
                for (i, point) in points.enumerated() {
                    let at = CGPoint(x: left + side * (0.14 + point.0 * 0.0072), y: side * (0.14 + point.1 * 0.0072))
                    if i == 0 { p.move(to: at) } else { p.addLine(to: at) }
                }
            }
            ZStack {
                Color(sd: 0x1C1D20)
                road.stroke(Color(sd: 0x303237), lineWidth: 5)
                line.stroke(Color.black.opacity(0.5), style: StrokeStyle(lineWidth: 7, lineCap: .round, lineJoin: .round))
                line.stroke(Color.white, style: StrokeStyle(lineWidth: 4, lineCap: .round, lineJoin: .round))
            }
        }
    }
}

private struct DriverTripDetail: View {
    let trip: JSON
    @Environment(\.presentationMode) private var presentation
    @State private var write: TeamNote?
    @State private var thanked = false

    var body: some View {
        let done = trip.s("status") == "completed", at = trip.s("at")
        let about = "Course \(trip.s("from")) → \(trip.s("to")), le \(webFormatIso(at, "d MMMM 'à' HH:mm")) (réf. \(trip.s("id").prefix(8)))."
        let day = webFormatIso(at, "EEEE d MMMM")
        return Screen("\(trip.s("from")) → \(trip.s("to"))", onClose: { presentation.wrappedValue.dismiss() }) {
            TripShape(shape: trip["shape"]).frame(height: 170).clipShape(RoundedRectangle(cornerRadius: 20)).overlay(RoundedRectangle(cornerRadius: 20).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
            RPBox {
                DPRow(label: day.prefix(1).uppercased() + day.dropFirst(), value: done ? webFormatIso(trip.s("startAt"), "HH:mm") + " → " + webFormatIso(at, "HH:mm") : webFormatIso(at, "HH:mm"))
                if trip.d("km") > 0 { RPLine(); DPRow(label: "Distance", value: String(format: "%.1f km", trip.d("km")).replacingOccurrences(of: ".", with: ",")) }
                RPLine(); DPRow(label: "Payée par", value: trip.b("cash") ? "Espèces" : "Carte")
            }
            if done {
                RPBox {
                    DPRow(label: "Prix de la course", value: euro(trip.d("price")))
                    if trip.d("commission") > 0 { RPLine(); DPRow(label: "Commission StrasDrive (\(trip.i("commissionRate")) %)", value: "−" + euro(trip.d("commission"))) }
                    if trip.d("tip") > 0 { RPLine(); DPRow(label: "Pourboire", value: "+" + euro(trip.d("tip")), tint: Theme.ok) }
                    RPLine(); DPRow(label: "Vous gagnez", value: euro(trip.d("earnings") + trip.d("tip")), tint: Theme.ok)
                }
                if trip.d("tip") > 0 {
                    let sent = thanked || trip.b("thanked")
                    RPButton(title: sent ? "Client remercié" : "Remercier le client", icon: sent ? "heart.fill" : "heart") {
                        thanked = true
                        Task { do { _ = try await NativeAPI.shared.call("POST", "/rides/\(trip.s("id"))/thank", body: [:]) } catch { thanked = false } }
                    }.disabled(sent).opacity(sent ? 0.5 : 1)
                }
            } else { Text("Cette course a été annulée.").font(.system(size: 14)).foregroundColor(Theme.muted) }
            RPBox {
                RPLink(icon: "shippingbox", title: "Un objet a été oublié") { write = TeamNote(subject: "Objet oublié", title: "Un objet a été oublié", intro: about, hint: "Décrivez l’objet trouvé…") }
                RPLine()
                RPLink(icon: "flag", title: "Signaler un problème") { write = TeamNote(subject: "Course et prise en charge", title: "Signaler un problème", intro: about) }
            }
        }
        .preferredColorScheme(.dark)
        .sheet(item: $write) { WriteTeam(note: $0) }
    }
}

/// Libellé à gauche, valeur à droite.
struct DPRow: View {
    let label: String
    let value: String
    var tint: Color = .white
    var body: some View {
        HStack(spacing: 14) {
            Text(label).font(.system(size: 14.5)).foregroundColor(Theme.muted)
            Spacer(minLength: 0)
            Text(value).font(.system(size: 15, weight: .bold)).foregroundColor(tint).multilineTextAlignment(.trailing)
        }.frame(minHeight: 48)
    }
}

/// Écrire à l'équipe : l'objet est déjà choisi, il ne reste que le message.
struct TeamNote: Identifiable {
    var id: String { subject + title }
    let subject: String, title: String
    var intro = ""
    var hint = "Expliquez en quelques mots…"
    /// « idea » ou « report » : part dans les idées et signalements.
    var feedback: String?
}

/// Ouvre directement la conversation : le message part tout de suite et la réponse arrive au même endroit.
struct WriteTeam: View {
    let note: TeamNote
    var onSent: () -> Void = {}
    var close: (() -> Void)?
    var body: some View { WebConversationView(thread: nil, note: note, close: close, onSent: { _ in onSent() }) }
}

/// Bulle « en train d'écrire » : trois points qui montent l'un après l'autre.
struct TypingDots: View {
    var body: some View {
        DotsLayer().frame(width: 34, height: 18)
            .accessibilityElement(children: .ignore).accessibilityLabel("L’assistant automatique écrit")
    }
}

/// Animation confiée au système : elle ne redessine pas la conversation à chaque image, donc ne gêne pas son défilement.
private struct DotsLayer: UIViewRepresentable {
    func makeUIView(context: Context) -> DotsView { DotsView() }
    func updateUIView(_ view: DotsView, context: Context) {}

    final class DotsView: UIView {
        private let dots = (0..<3).map { _ in CALayer() }
        override init(frame: CGRect) {
            super.init(frame: frame)
            for dot in dots { dot.backgroundColor = UIColor.white.cgColor; dot.cornerRadius = 3.5; dot.opacity = 0.35; layer.addSublayer(dot) }
        }
        required init?(coder: NSCoder) { nil }
        override func layoutSubviews() {
            super.layoutSubviews()
            for (i, dot) in dots.enumerated() { dot.frame = CGRect(x: 1.5 + CGFloat(i) * 12, y: bounds.midY - 3.5, width: 7, height: 7) }
        }
        override func didMoveToWindow() {
            super.didMoveToWindow()
            guard window != nil else { return }
            let start = layer.convertTime(CACurrentMediaTime(), from: nil)
            for (i, dot) in dots.enumerated() {
                let up = CAKeyframeAnimation(keyPath: "transform.translation.y"); up.values = [0, -4, 0, 0]
                let light = CAKeyframeAnimation(keyPath: "opacity"); light.values = [0.35, 1, 0.35, 0.35]
                let group = CAAnimationGroup()
                for step in [up, light] { step.keyTimes = [0, 0.25, 0.5, 1]; step.duration = 1.2 }
                group.animations = [up, light]; group.duration = 1.2; group.repeatCount = .infinity
                group.beginTime = start + Double(i) * 0.16; group.isRemovedOnCompletion = false
                dot.add(group, forKey: "dots")
            }
        }
    }
}

/// Vide pour de bon le champ après l'envoi : à la fin d'une dictée, iOS y remet le texte que l'on vient d'envoyer.
@MainActor
func clearTyped(_ message: String) {
    func focused(_ view: UIView) -> UIView? {
        if view.isFirstResponder { return view }
        for sub in view.subviews { if let found = focused(sub) { return found } }
        return nil
    }
    func field() -> UIView? {
        for scene in UIApplication.shared.connectedScenes {
            for window in (scene as? UIWindowScene)?.windows ?? [] { if let found = focused(window) { return found } }
        }
        return nil
    }
    func wipe() {
        guard let view = field() else { return }
        func same(_ text: String?) -> Bool { (text ?? "").trimmingCharacters(in: .whitespacesAndNewlines) == message }
        if let input = view as? UITextField, same(input.text) { input.text = ""; input.sendActions(for: .editingChanged) }
        if let input = view as? UITextView, same(input.text) { input.text = ""; input.delegate?.textViewDidChange?(input) }
    }
    // Quitter puis reprendre le champ termine la dictée ; le clavier reste en place.
    if let view = field() { view.resignFirstResponder(); view.becomeFirstResponder() }
    wipe()
    Task { @MainActor in
        for wait in [50, 250, 500, 800] { try? await Task.sleep(nanoseconds: UInt64(wait) * 1_000_000); wipe() }
    }
}

/// Un responsable suit déjà cette demande : l'assistant automatique n'écrira pas.
func humanFollows(_ thread: JSON) -> Bool {
    guard let last = thread.a("messages").last(where: { $0.s("from") == "admin" }) else { return false }
    return !last.b("bot") && thread.s("status") != "resolved"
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
    @State private var warnings: [JSON] = []
    @State private var write: TeamNote?
    @State private var read: [String: String] = [:]
    @State private var selected: JSON?
    @State private var warningOpen = false
    @State private var deleteTarget: JSON?
    @State private var tick = 0

    private var readKey: String { "sd-inbox-read:\(session.user.s("id", "account"))" }

    var body: some View {
        WebScreen {
            HStack {
                WebTitle(text: "Inbox")
                Spacer()
                Button { warningOpen = true } label: {
                    Image(systemName: worst == nil ? "checkmark.shield" : "exclamationmark.shield").font(.system(size: 19, weight: .semibold)).foregroundColor(worst.map { warningTint($0) } ?? Theme.ok)
                        .frame(width: 44, height: 44).background(Circle().fill(Theme.raised)).overlay(Circle().stroke(Color(sd: 0x2F2F33), lineWidth: 1))
                }.buttonStyle(TapStyle()).accessibilityLabel(warnings.isEmpty ? "Aucun avertissement" : "Avertissements : \(warnings.count)")
            }
            RPTitle(text: "De quoi s’agit-il ?")
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                ForEach(WebInboxView.topics, id: \.0) { title, subject, icon in
                    DPTile(icon: icon, title: title) { write = TeamNote(subject: subject, title: title) }
                }
            }
            if !error.isEmpty { ErrorText(message: error); WebButton(title: "Réessayer", full: false) { tick += 1 } }
            if threads == nil && error.isEmpty { ProgressView().frame(maxWidth: .infinity) }
            if let list = threads, !list.isEmpty {
                RPTitle(text: "Vos échanges")
                RPBox {
                    ForEach(Array(list.enumerated()), id: \.offset) { i, t in
                        if i > 0 { RPLine() }
                        card(t).contextMenu { Button(role: .destructive) { deleteTarget = t } label: { Label("Supprimer", systemImage: "trash") } }
                    }
                }
            }
            if hasMore { WebButton(title: "Charger les échanges plus anciens") { page += 1 } }
        }
        .onSaved("/drivers/me/inbox/support", "/drivers/me/feedback") { _ in Task { await load() } }
        .task(id: "\(page)-\(tick)") {
            read = (UserDefaults.standard.dictionary(forKey: readKey) as? [String: String]) ?? [:]
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(nanoseconds: 15_000_000_000)
            }
        }
        .background(Color.clear.sheet(isPresented: $warningOpen) {
            WarningsSheet(warnings: warnings) { note in
                warningOpen = false
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { write = note }
            }
        })
        .background(Color.clear.sheet(item: $write) { WriteTeam(note: $0, onSent: { tick += 1 }) })
        .sheet(isPresented: Binding(get: { selected != nil }, set: { if !$0 { selected = nil } })) {
            WebConversationView(thread: threads?.first { $0.s("id") == selected?.s("id") } ?? selected, onSent: { thread in
                if let thread = thread {
                    threads = [thread] + (threads ?? []).filter { $0.s("id") != thread.s("id") }
                    markRead(thread)
                }
                tick += 1
            })
        }
        .alert(isPresented: Binding(get: { deleteTarget != nil }, set: { if !$0 { deleteTarget = nil } })) {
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
        if let res = try? await NativeAPI.shared.call("GET", "/drivers/me/warnings") { warnings = res.a("warnings") }
    }

    private func markRead(_ t: JSON) {
        read["support:\(t.s("id"))"] = t.s("updatedAt")
        UserDefaults.standard.set(read, forKey: readKey)
    }

    static let topics: [(String, String, String)] = [
        ("Une course", "Course et prise en charge", "point.topleft.down.curvedto.point.bottomright.up"), ("Un virement", "Portefeuille et virement", "wallet.pass"),
        ("Mes documents", "Documents professionnels", "doc.text"), ("Mon véhicule", "Véhicule et gamme", "car"),
        ("Un passager", "Comportement d’un passager", "person"), ("Autre chose", "Autre demande", "plus"),
    ]
    private var worst: JSON? { warnings.max { WebInboxView.rank($0) < WebInboxView.rank($1) } }
    private static func rank(_ w: JSON) -> Int { ["mild", "medium", "severe", "critical"].firstIndex(of: w.s("degree")) ?? 0 }

    private func icon(_ subject: String) -> String {
        if subject.lowercased().contains("avertissement") { return "exclamationmark.shield" }
        if subject.lowercased().contains("oubli") { return "mappin.and.ellipse" }
        if let topic = WebInboxView.topics.first(where: { $0.1 == subject }) { return topic.2 }
        if subject.lowercased().contains("paiement") { return "wallet.pass" }
        return subject.lowercased().contains("course") ? WebInboxView.topics[0].2 : "bubble.left.and.bubble.right"
    }

    private func card(_ t: JSON) -> some View {
        let last = t.a("messages").last ?? [:]
        let answered = last.s("from") == "admin"
        let done = t.s("status") == "resolved", sent = t.b("waitingHuman")
        let unread = answered && read["support:\(t.s("id"))"] != t.s("updatedAt")
        return Button { markRead(t); selected = t } label: {
            HStack(spacing: 12) {
                RPIcon(icon: icon(t.s("subject")))
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 7) {
                        Text(t.s("subject")).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white).lineLimit(1)
                        if unread { Circle().fill(Color.white).frame(width: 8, height: 8) }
                    }
                    Text((last.s("from") == "driver" ? "Vous : " : "") + last.s("text", "Nouvel échange")).font(.system(size: 13)).foregroundColor(Theme.muted).lineLimit(1)
                }.frame(maxWidth: .infinity, alignment: .leading)
                Text(done ? "Terminé" : sent ? "Transmis" : (answered ? "Répondu" : "En attente")).font(.system(size: 13, weight: .semibold)).foregroundColor(!done && !sent && answered ? Theme.ok : Theme.muted).fixedSize()
            }.padding(.vertical, 10).contentShape(Rectangle())
        }.buttonStyle(TapStyle())
    }
}

func warningTint(_ w: JSON) -> Color {
    switch w.s("degree") {
    case "mild": return Color(sd: 0xEAB308)
    case "medium": return Color(sd: 0xF97316)
    case "critical": return Color(sd: 0xB91C1C)
    default: return Color(sd: 0xEF4444)
    }
}

/// Tuile : icône en haut, titre en bas.
struct DPTile: View {
    let icon: String, title: String
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 0) {
                Image(systemName: icon).font(.system(size: 19)).foregroundColor(.white).frame(height: 24)
                Spacer(minLength: 12)
                Text(title).font(.system(size: 14.5, weight: .bold)).foregroundColor(.white).multilineTextAlignment(.leading)
            }
            .padding(14).frame(maxWidth: .infinity, minHeight: 84, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 18).fill(Theme.card)).overlay(RoundedRectangle(cornerRadius: 18).stroke(Color(sd: 0x2F2F33), lineWidth: 1)).contentShape(Rectangle())
        }.buttonStyle(TapStyle())
    }
}

/// Trois boucliers, chacun de la couleur de son avertissement, puis toutes les informations.
struct WarningsSheet: View {
    let warnings: [JSON]
    let onContest: (TeamNote) -> Void
    @Environment(\.presentationMode) private var presentation
    @State private var picked: JSON?

    var body: some View {
        let shown = warnings.count == 1 ? warnings.first : picked
        let stopped = warnings.contains { $0.s("degree") == "critical" }
        let order = Array(warnings.reversed())
        return ZStack {
            Theme.card.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    HStack {
                        Text(warnings.isEmpty ? "Aucun avertissement" : (warnings.count > 1 && shown == nil ? "Avertissements" : "Avertissement")).font(.system(size: 21, weight: .bold)).foregroundColor(.white)
                        Spacer()
                        CloseX { presentation.wrappedValue.dismiss() }
                    }
                    HStack(spacing: 10) {
                        ForEach(0..<3, id: \.self) { i in
                            shield(stopped ? Color(sd: 0xB91C1C) : (i < order.count ? warningTint(order[i]) : nil))
                        }
                    }
                    Text(stopped ? "Compte suspendu" : "\(min(3, warnings.count)) sur 3. À 3, le compte est suspendu.").font(.system(size: 14)).foregroundColor(Theme.muted)
                    if let w = shown {
                        RPBox {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(w.s("reason")).font(.system(size: 16, weight: .bold)).foregroundColor(.white)
                                Text("Un signalement a été vérifié par notre équipe.").font(.system(size: 14)).foregroundColor(Color(sd: 0xC9CCD4))
                            }.padding(.vertical, 13)
                            RPLine(); DPRow(label: "Reçu le", value: webFormatIso(w.s("receivedAt"), "d MMMM"))
                            RPLine(); DPRow(label: "Gravité", value: w.s("label"), tint: warningTint(w))
                            RPLine(); DPRow(label: w.s("expiresAt").isEmpty ? "Durée" : "Disparaît le", value: w.s("expiresAt").isEmpty ? "Sans limite" : webFormatIso(w.s("expiresAt"), "d MMMM"))
                        }
                        RPButton(title: "Contester") {
                            onContest(TeamNote(subject: "Contester un avertissement", title: "Contester", intro: "Avertissement « \(w.s("reason")) » (\(w.s("label"))) reçu le \(webFormatIso(w.s("receivedAt"), "d MMMM")).", hint: "Expliquez pourquoi…"))
                        }
                        if warnings.count > 1 { RPButton(title: "Tous les avertissements", icon: "chevron.left", white: false) { picked = nil } }
                    } else if !warnings.isEmpty {
                        RPBox {
                            ForEach(Array(warnings.enumerated()), id: \.offset) { i, w in
                                if i > 0 { RPLine() }
                                Button { picked = w } label: {
                                    HStack(spacing: 12) {
                                        shield(warningTint(w))
                                        RPText(title: w.s("reason"), detail: webFormatIso(w.s("receivedAt"), "d MMM") + " · " + (w.s("expiresAt").isEmpty ? "sans limite" : "jusqu’au " + webFormatIso(w.s("expiresAt"), "d MMM")))
                                        Text(w.s("label")).font(.system(size: 14, weight: .bold)).foregroundColor(warningTint(w)).fixedSize()
                                        Image(systemName: "chevron.right").font(.system(size: 13)).foregroundColor(Theme.muted)
                                    }.padding(.vertical, 10).contentShape(Rectangle())
                                }.buttonStyle(TapStyle())
                            }
                        }
                    }
                }.padding(18)
            }
        }.preferredColorScheme(.dark)
    }

    private func shield(_ tint: Color?) -> some View {
        Image(systemName: tint == nil ? "shield" : "exclamationmark.shield").font(.system(size: 19)).foregroundColor(tint ?? Color(sd: 0x55585F))
            .frame(width: 46, height: 46).background(Circle().fill(tint?.opacity(0.2) ?? Color(sd: 0x1F1F23)))
    }
}

struct WebConversationView: View {
    let thread: JSON?
    var note: TeamNote?
    var close: (() -> Void)?
    let onSent: (JSON?) -> Void
    @Environment(\.presentationMode) private var presentation
    @State private var text = ""
    @State private var category = ""
    @State private var other = ""
    @State private var sending = false
    @State private var error = ""
    /// Conversation à jour après l'envoi, et message parti mais pas encore enregistré.
    @State private var current: JSON?
    @State private var pending = ""
    private let subjects = ["Course et prise en charge", "Annulation de course", "Paiement d’une course", "Portefeuille et virement",
                            "Documents professionnels", "Véhicule et gamme", "Comportement d’un passager", "Objet oublié",
                            "Problème de GPS ou d’application", "Compte et accès"]
    private var shown: JSON? {
        guard let mine = current else { return thread }
        guard let given = thread, given.s("id") == mine.s("id"), given.s("updatedAt") > mine.s("updatedAt") else { return mine }
        return given
    }
    private var messages: [JSON] { shown?.a("messages") ?? [] }
    private var compose: Bool { shown == nil }
    private var picking: Bool { compose && note == nil && pending.isEmpty }
    private var subject: String { note?.subject ?? (category == "other" ? other.trimmingCharacters(in: .whitespaces) : category) }
    private var title: String { shown?.s("subject") ?? note?.title ?? (pending.isEmpty ? "Écrire à l’équipe" : subject) }
    private var typing: Bool { !pending.isEmpty && !(shown.map(humanFollows) ?? false) }

    var body: some View {
        NavigationView {
            ZStack {
                WebTheme.page.ignoresSafeArea()
                VStack(spacing: 0) {
                    if picking {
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
                                    if compose, let note = note { bubble("Assistant automatique", "", note.hint.hasPrefix("Expliquez en") ? "Expliquez-nous ce qui se passe. Je vous réponds tout de suite, et un responsable reprend si besoin." : note.hint, mine: false) }
                                    ForEach(Array(messages.enumerated()), id: \.offset) { _, m in
                                        let mine = m.s("from") == "driver"
                                        bubble(m.b("bot") ? "Assistant automatique" : m.s("from") == "admin" ? "Responsable StrasDrive" : (mine ? "Vous" : "Passager"), webFormatIso(m.s("createdAt"), "HH:mm"), m.s("text"), mine: mine)
                                    }
                                    if !pending.isEmpty { bubble("Vous", "", pending, mine: true) }
                                    if typing {
                                        HStack {
                                            TypingDots().padding(.horizontal, 14).padding(.vertical, 12)
                                                .background(RoundedRectangle(cornerRadius: 16).fill(WebTheme.stone))
                                                .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.white.opacity(0.08), lineWidth: 1))
                                            Spacer(minLength: 40)
                                        }
                                    }
                                    Color.clear.frame(height: 1).id("end")
                                }.padding(16)
                            }
                            .onAppear { proxy.scrollTo("end", anchor: .bottom) }
                            .onChange(of: "\(messages.count)-\(pending)") { _ in
                                // Plusieurs fois : la hauteur change encore juste après l'ajout de la bulle et des trois points.
                                for delay in [0.0, 0.12, 0.4] { DispatchQueue.main.asyncAfter(deadline: .now() + delay) { proxy.scrollTo("end", anchor: .bottom) } }
                            }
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
                                Text("Envoyer").font(.system(size: 14.5, weight: .bold))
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
            .sheetBar(title) { if let close = close { close() } else { presentation.wrappedValue.dismiss() } }
        }
        .preferredColorScheme(.dark)
        // La réponse d'un responsable apparaît sans fermer la conversation.
        .task(id: shown?.s("id") ?? "") {
            guard let id = shown?.s("id"), !id.isEmpty else { return }
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 15_000_000_000)
                guard !Task.isCancelled, !sending, let res = try? await NativeAPI.shared.call("GET", "/drivers/me/inbox?page=1"), !sending else { continue }
                if let next = res.a("threads").first(where: { $0.s("id") == id }) { current = next }
            }
        }
    }

    private func bubble(_ who: String, _ time: String, _ message: String, mine: Bool) -> some View {
        HStack {
            if mine { Spacer(minLength: 40) }
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 8) {
                    Text(who).font(.system(size: 11.5, weight: .semibold)).foregroundColor(mine ? WebTheme.accent : WebTheme.grey)
                    if !time.isEmpty { Text(time).font(.system(size: 11.5)).foregroundColor(WebTheme.grey) }
                }
                Text(message).font(.system(size: 14.5)).foregroundColor(.white)
            }
            .padding(12)
            .background(RoundedRectangle(cornerRadius: 16).fill(mine ? Color(sd: 0xFFFFFF, alpha: 0.16) : WebTheme.stone))
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(mine ? Color(sd: 0xFFFFFF, alpha: 0.35) : Color.white.opacity(0.08), lineWidth: 1))
            if !mine { Spacer(minLength: 40) }
        }
    }

    private func send() {
        let message = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(note?.feedback == nil ? 3800 : 2000))
        guard !message.isEmpty, !sending else { return }
        // Le message s'affiche et le champ se vide tout de suite ; l'envoi continue derrière.
        sending = true; error = ""; pending = message; text = ""
        Task { @MainActor in clearTyped(message) }
        var path = "/drivers/me/inbox/support"
        var body: JSON = ["text": message]
        if let open = shown { body["id"] = open.s("id") }
        else if let kind = note?.feedback { path = "/drivers/me/feedback"; body = ["kind": kind, "message": message, "chat": true] }
        else {
            body["subject"] = subject
            if let intro = note?.intro, !intro.isEmpty { body["text"] = intro + "\n" + message }
        }
        Task {
            do {
                let res = try await NativeAPI.shared.call("POST", path, body: body)
                if res.has("thread") { current = res.o("thread") }
                onSent(res.has("thread") ? res.o("thread") : nil)
            } catch {
                self.error = error.localizedDescription
                if text.isEmpty { text = message }
            }
            pending = ""; sending = false
        }
    }
}

// MARK: - Réserv (réservations acceptées)

struct WebDriverReservationsView: View {
    @State private var items: [JSON] = []
    /// Acceptées puis annulées par le client : affichées jusqu'à « Compris ».
    @State private var canceled: [JSON] = []
    @State private var loading = true
    @State private var error = ""
    @State private var picked = ""
    @State private var cancelId: String?
    @State private var starting = false

    var body: some View {
        let sorted = items.sorted { (webParseIso($0.s("scheduled_at")) ?? .distantFuture) < (webParseIso($1.s("scheduled_at")) ?? .distantFuture) }
        let next = sorted.first { $0.s("id") == picked } ?? sorted.first
        let later = sorted.filter { $0.s("id") != next?.s("id") }
        return WebScreen {
            WebTitle(text: "Réservations")
            ErrorText(message: error)
            if loading { ProgressView().frame(maxWidth: .infinity) }
            if !canceled.isEmpty {
                RPBox {
                    ForEach(canceled.map { IdentifiedJSON(json: $0) }) { wrap in
                        HStack(spacing: 12) {
                            RPDate(iso: wrap.json.s("scheduled_at"))
                            RPText(title: "\(webFormatIso(wrap.json.s("scheduled_at"), "HH:mm")) · \(wrap.json.s("dropoff_address").components(separatedBy: ",").first ?? "")", detail: "Annulée par le client", tint: Color(sd: 0xFF6B6B))
                            Spacer(minLength: 0)
                        }.padding(.vertical, 9)
                    }
                    RPButton(title: "Compris", white: false, height: 44) { dismissCanceled() }.padding(.top, 4).padding(.bottom, 14)
                }
            }
            if !loading && error.isEmpty && next == nil && canceled.isEmpty {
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
        .onSaved("/drivers/me/accepted-reservations", "/drivers/me/advance-reservations", "/rides/") { _ in Task { await load() } }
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
            let res = try await NativeAPI.shared.call("GET", "/drivers/me/accepted-reservations")
            let fresh = res.a("reservations"), gone = res.a("canceled")
            if !sameJSON(["list": canceled], ["list": gone]) { canceled = gone }
            let count = gone.count + fresh.filter { $0.s("status") == "modified_pending" }.count
            if MenuBadge.shared.reservations != count { MenuBadge.shared.reservations = count }
            if !sameJSON(["list": items], ["list": fresh]) { items = fresh }
            NativePush.scheduleReminders(items)
            error = ""
        } catch { self.error = error.localizedDescription }
        loading = false
    }

    private func dismissCanceled() {
        let ids = canceled.map { $0.s("id") }
        canceled = []
        // L'envoi relit la liste ; s'il échoue, elle revient toute seule à la prochaine lecture.
        Task { _ = try? await NativeAPI.shared.call("POST", "/drivers/me/accepted-reservations/seen", body: ["ids": ids]) }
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
                    else {
                        let ready = canStart(item)
                        RPButton(title: ready ? "Démarrer" : startText(item), icon: "play", white: ready, busy: starting) { start(item) }
                            .disabled(!ready).opacity(ready ? 1 : 0.5)
                    }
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

    /// « Démarrer » s'ouvre 45 minutes avant l'heure (START_BEFORE_MS du site).
    private func opensAt(_ item: JSON) -> Date { (webParseIso(item.s("scheduled_at")) ?? .distantFuture).addingTimeInterval(-45 * 60) }
    private func canStart(_ item: JSON) -> Bool { opensAt(item) <= Date() }
    private func startText(_ item: JSON) -> String {
        let at = opensAt(item)
        guard at.timeIntervalSinceNow < 12 * 3600 else { return "45 min avant" }
        let f = DateFormatter()
        f.locale = Locale(identifier: "fr_FR"); f.timeZone = TimeZone(identifier: "Europe/Paris"); f.dateFormat = "HH:mm"
        return "Dès " + f.string(from: at)
    }

    /// Le chauffeur part chercher le client : même écran que pour une course normale, et le client est prévenu.
    private func start(_ item: JSON) {
        guard !starting else { return }
        starting = true; error = ""
        Task {
            do { _ = try await NativeAPI.shared.call("POST", "/drivers/me/accepted-reservations/start", body: ["id": item.s("id")]) }
            catch { self.error = error.localizedDescription }
            starting = false
        }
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
        .onSaved("/drivers/me/gold") { _ in tick += 1 }
        .task(id: tick) {
            while !Task.isCancelled {
                do { let fresh = try await NativeAPI.shared.call("GET", "/drivers/me/private-clients"); if !sameJSON(data, fresh) { data = fresh }; error = "" } catch { self.error = error.localizedDescription }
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

/// L'avion glisse du départ jusqu'à sa place à l'ouverture, puis avance avec le temps.
private struct FlightLine: View {
    let item: JSON
    @State private var shown: CGFloat = 0

    /// Place de l'avion (nil : vol annulé) et phrase dessous ; même calcul que le site.
    private var state: (CGFloat?, String) {
        if item.s("status") == "cancelled" { return (nil, "Ce vol est annulé") }
        let here = webParseIso(item.s("actual", item.s("estimated", item.s("scheduled")))) ?? Date()
        let duration = max(1, item.d("durationMinutes", 110)) * 60
        let left = here.timeIntervalSinceNow
        let minutes = max(1, Int((left / 60).rounded()))
        let wait = minutes < 60 ? "\(minutes) min" : "\(minutes / 60) h \(String(format: "%02d", minutes % 60))"
        if item.s("direction") == "departure" {
            return left > 0 ? (0, "Décolle dans \(wait)") : (CGFloat(min(1, -left / duration)), "En vol")
        }
        if left <= 0 || item.s("status") == "completed" { return (1, "Atterri") }
        if left > duration { return (0, "Pas encore parti") }
        return (CGFloat(1 - left / duration), "Atterrit dans \(wait)")
    }

    var body: some View {
        let now = state
        return VStack(alignment: .leading, spacing: 2) {
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color(sd: 0x2F2F33)).frame(height: 3)
                    if now.0 != nil {
                        Capsule().fill(Color.white).frame(width: max(0, g.size.width * shown), height: 3)
                        Image(systemName: "airplane").font(.system(size: 17)).foregroundColor(.white).frame(width: 28, height: 24)
                            .background(Color(sd: 0x141416)).offset(x: (g.size.width - 28) * shown)
                    }
                }.frame(height: 24)
            }.frame(height: 24)
            Text(now.1).font(.system(size: 13)).foregroundColor(now.0 == nil ? Color(sd: 0xFF5C5C) : .white)
        }
        .padding(.vertical, 3)
        .onAppear { withAnimation(.easeOut(duration: 1.6)) { shown = now.0 ?? 0 } }
        .onChange(of: now.1) { _ in withAnimation(.easeOut(duration: 1.6)) { shown = state.0 ?? 0 } }
    }
}

private struct TrafficTabs: View {
    @Binding var kind: String
    @Namespace private var space
    var body: some View {
        HStack(spacing: 0) {
            ForEach([("flight", "Aéroport d'Entzheim", "airplane"), ("train", "Gare Centrale", "tram.fill")], id: \.0) { k, label, icon in
                let on = kind == k
                Button { kind = k } label: {
                    HStack(spacing: 8) {
                        Image(systemName: icon)
                        Text(label).font(.system(size: 14.5, weight: .semibold)).multilineTextAlignment(.center)
                    }
                    .foregroundColor(on ? WebTheme.accent : Color(sd: 0xA4A9B4))
                    .frame(maxWidth: .infinity, minHeight: 54)
                    .background(ZStack { if on { RoundedRectangle(cornerRadius: 20).fill(Color(sd: 0x242428)).matchedGeometryEffect(id: "pastille", in: space) } })
                    .contentShape(Rectangle())
                }.buttonStyle(TapStyle())
            }
        }
        .animation(.spring(response: 0.28, dampingFraction: 0.86), value: kind)
        .padding(5).background(RoundedRectangle(cornerRadius: 24).fill(WebTheme.stone))
        .overlay(RoundedRectangle(cornerRadius: 24).stroke(Color.white.opacity(0.08), lineWidth: 1))
    }
}

/// Un vol ou un train : départ, arrivée, heure, voie ou porte. La même fiche pour le chauffeur et le client.
struct TransportInfo: View {
    let item: JSON
    var notes: [String] = []
    /// Place gardée à droite du titre (signet du chauffeur).
    var side: CGFloat = 0

    private static func planned(_ item: JSON) -> Bool { item.s("status") == "scheduled" || ["", "Prévu", "Statut non publié"].contains(item.s("statusText")) }
    static func label(_ item: JSON) -> String { planned(item) ? "Prévu" : item.s("statusText") }
    private var tint: Color {
        switch item.s("status") {
        case "cancelled": return Color(sd: 0xFF5C5C)
        case "delayed": return Color(sd: 0xE9A23B)
        default: return TransportInfo.planned(item) ? Color(sd: 0xA4A9B4) : Color(sd: 0x3FBF87)
        }
    }
    private var flight: Bool { item.s("kind") == "flight" }

    /// « Air France 7748 » : le code de la compagnie n'est pas répété.
    private var name: String {
        var number = item.s("number")
        if flight, !item.s("carrier").isEmpty { number = number.replacingOccurrences(of: "^[A-Z0-9]{2}\\s*(?=\\d)", with: "", options: .regularExpression) }
        return [item.s("carrier"), number].filter { !$0.isEmpty }.joined(separator: " ")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Image(systemName: flight ? "airplane" : "tram.fill").font(.system(size: 17)).foregroundColor(.white)
                    .frame(width: 38, height: 38).background(RoundedRectangle(cornerRadius: 11).fill(Color.white.opacity(0.1)))
                Text(name).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white).lineLimit(1)
                Spacer(minLength: 4)
                Text(TransportInfo.label(item)).font(.system(size: 12, weight: .semibold)).foregroundColor(tint).lineLimit(1).fixedSize()
                    .padding(.horizontal, 10).padding(.vertical, 5).background(Capsule().fill(tint.opacity(0.13)))
            }.padding(.trailing, side)
            Rectangle().fill(Color(sd: 0x242428)).frame(height: 1).padding(.top, 12).padding(.bottom, 6)
            VStack(spacing: 0) {
                end(from: true)
                if flight { FlightLine(item: item).id(item.s("id")) }
                end(from: false)
            }
            .background(Rectangle().fill(flight ? Color.clear : Color(sd: 0x3A3A40)).frame(width: 2).padding(.vertical, 28).padding(.leading, 4), alignment: .leading)
            ForEach(notes, id: \.self) { note in
                Text(note).font(.system(size: 12.5, weight: .semibold)).foregroundColor(Color(sd: 0xE9A23B)).padding(.top, 4)
            }
        }
    }

    private func clock(_ iso: String) -> String { webFormatIso(iso, "HH:mm") }

    private func end(from: Bool) -> some View {
        let here = from == (item.s("direction") == "departure") // cette ligne est Strasbourg
        let late = here && item.s("status") != "cancelled" && !item.s("estimated").isEmpty && item.s("estimated") != item.s("scheduled")
        let voie = flight ? item.s("gate") : (here ? item.s("platform") : item.s("otherPlatform"))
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
            if !flight || on { platform(voie, on) }
        }.frame(minHeight: 56)
    }

    private func platform(_ voie: String, _ on: Bool) -> some View {
        let text: Color = on ? .black : (voie.isEmpty ? Color(sd: 0x6F737C) : .white)
        let back: Color = on ? .white : (voie.isEmpty ? Color(sd: 0x1A1A1D) : Color(sd: 0x242428))
        return VStack(spacing: 0) {
            Text(flight ? "Porte" : "Voie").font(.system(size: 10)).foregroundColor(on ? Color(sd: 0x55585F) : Color(sd: 0xA4A9B4))
            Text(voie.isEmpty ? "–" : voie).font(.system(size: 17, weight: .bold)).foregroundColor(text).lineLimit(1)
        }
        .padding(.horizontal, 6).frame(minWidth: 52, minHeight: 46).background(RoundedRectangle(cornerRadius: 12).fill(back))
    }
}

extension View {
    func transportBox() -> some View {
        padding(14).background(RoundedRectangle(cornerRadius: 18).fill(Color(sd: 0x141416)))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }
}

/// Liste construite au fil du défilement : même avec 300 trains, le changement d'onglet est immédiat.
struct TransportList<Card: View>: View {
    let items: [JSON]
    /// Change avec l'onglet : la nouvelle liste apparaît en douceur.
    let key: String
    let card: (JSON) -> Card
    init(_ items: [JSON], key: String, @ViewBuilder card: @escaping (JSON) -> Card) {
        var seen = Set<String>()
        self.items = items.filter { seen.insert($0.s("id")).inserted }
        self.key = key
        self.card = card
    }
    var body: some View {
        LazyVStack(spacing: 12) {
            ForEach(items.map { IdentifiedJSON(json: $0) }) { wrap in card(wrap.json) }
        }
        .modifier(FadeIn())
        .id(key)
    }
}

private struct FadeIn: ViewModifier {
    @State private var shown = false
    func body(content: Content) -> some View {
        content.opacity(shown ? 1 : 0).onAppear { withAnimation(.easeOut(duration: 0.18)) { shown = true } }
    }
}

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
        .onSaved("/drivers/me/gold") { _ in Task { await loadGold() } }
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
            if !sameJSON(data, next) { data = next }
            error = ""
        } catch { self.error = error.localizedDescription }
    }

    private func clock(_ iso: String) -> String { webFormatIso(iso, "HH:mm") }

    @ViewBuilder private var traffic: some View {
        let now = Date()
        let items = (data?.a("items") ?? []).filter {
            // Les vols restent 20 minutes de plus, le temps de voir l'avion arrivé.
            $0.s("kind") == kind && $0.s("direction") == direction && (kind == "flight" || $0.s("status") != "completed") &&
                (webParseIso($0.s("actual", $0.s("estimated", $0.s("scheduled")))) ?? .distantPast) > now.addingTimeInterval(kind == "flight" ? -1200 : 0)
        }
        HStack {
            WebTitle(text: "Trafic")
            Spacer()
            WebSquareIcon(icon: "arrow.clockwise") { tick += 1 }
        }
        TrafficTabs(kind: $kind)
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
        TransportList(items, key: kind + direction) { trainCard($0) }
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

    /// Même fiche que côté client ; ici, un appui ouvre le détail et le signet l'enregistre.
    private func trainCard(_ item: JSON) -> some View {
        Button { selected = item } label: {
            TransportInfo(item: item, notes: (notes[item.s("id")] ?? [:]).values.sorted(), side: 46).transportBox().contentShape(Rectangle())
        }
        .buttonStyle(TapStyle())
        .overlay(bookmark(item).padding(.top, 15).padding(.trailing, 14), alignment: .topTrailing)
    }

    private func detail(_ sel: JSON) -> some View {
        let rows: [(String, String)] = [
            ("Trajet", sel.s("direction") == "arrival" ? "\(sel.s("city")) → Strasbourg" : "Strasbourg → \(sel.s("city"))"),
            ("Heure prévue", clock(sel.s("scheduled"))), ("Heure estimée", clock(sel.s("estimated"))), ("Statut", TransportInfo.label(sel)),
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
    var id: String { json.s("id", json.s("type", "detail")) }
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
        .onSaved("/riders/me/favorite", "/private-clients/") { _ in Task { await load() } }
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
    /// Trajet dont le prix est affiché. La fenêtre reçoit les adresses elles-mêmes : sinon elle s'ouvrait vide.
    @State private var quote: Quote?
    @State private var error = ""
    @State private var info = ""

    private static func firstSlot() -> Date {
        let step = 300.0
        return Date(timeIntervalSince1970: (Date().addingTimeInterval(3600).timeIntervalSince1970 / step).rounded(.up) * step)
    }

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
                    if let b = try? await NativeAPI.shared.call("GET", "/riders/me/transport-board?day=\(WebEarningsView.parisDay())") { if !sameJSON(board, b) { board = b }; boardError = false } else { boardError = true }
                    await load()
                }
                try? await Task.sleep(nanoseconds: 30_000_000_000)
            }
        }
        .onSaved("/riders/me/scheduled-requests") { _ in Task { await load() } }
        .onChange(of: flow.tab) { if $0 == 2 { take(); Task { await load() } } }
        .onChange(of: mode) { _ in search = "" }
        .onAppear { take() }
        .sheet(item: $quote) { trip in
            PriceSheet(pickup: trip.pickup, dropoff: trip.dropoff, summary: upperFirst(webFormat(trip.date, "EEEE d MMMM 'à' HH:mm")), confirm: "Réserver") { vehicle, payment, total in try await book(trip, vehicle, payment, total) }
        }
        .sheet(isPresented: $listOpen) { ReservationsSheet(requests: $requests, reload: load) }
    }

    @ViewBuilder private var address: some View {
        if let t = transport {
            VStack(spacing: 12) {
                TransportInfo(item: t)
                RPButton(title: t.s("kind") == "flight" ? "Retirer ce vol" : "Retirer ce train", white: false, height: 44) { transport = nil }
            }.transportBox()
        }
        RPRoute(pickup: $pickup, dropoff: $dropoff, onError: { error = $0 })
        RPLabel(text: "Jour")
        RPDays(date: $date).padding(.top, -6)
        RPLabel(text: "Heure")
        RPHour(date: $date).padding(.top, -10)
        ErrorText(message: error)
        if !info.isEmpty { Text(info).font(.system(size: 14)).foregroundColor(Theme.ok) }
        RPButton(title: "Voir le prix") { check() }
    }

    @ViewBuilder private var schedule: some View {
        let flight = mode == "flight"
        let items = shown
        RPSegment(options: [("departure", "Je pars", ""), ("arrival", "J’arrive", "")], value: $direction, soft: true)
        TextField(flight ? "Numéro de vol ou ville" : "Numéro de train ou ville", text: $search).font(.system(size: 16)).foregroundColor(.white).disableAutocorrection(true)
            .padding(.horizontal, 16).frame(minHeight: 52).background(RoundedRectangle(cornerRadius: 16).fill(Theme.card)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
        if items.isEmpty {
            RPBox { RPEmpty(text: board == nil ? (boardError ? "Horaires indisponibles pour le moment." : "Chargement…") : flight ? "Aucun vol pour le moment." : "Aucun train pour le moment.") }
        }
        TransportList(items, key: mode + direction) { item in
            VStack(spacing: 12) {
                TransportInfo(item: item)
                RPButton(title: flight ? "Choisir ce vol" : "Choisir ce train", height: 46) { choose(item) }
            }.transportBox()
        }
    }

    private var shown: [JSON] {
        let words = search.trimmingCharacters(in: .whitespaces).lowercased()
        return (board?.a("items") ?? []).filter { item in
            guard item.s("kind") == mode, item.s("direction") == direction, !["completed", "cancelled"].contains(item.s("status")) else { return false }
            // Déjà parti ou arrivé : plus rien à réserver.
            guard (webParseIso(item.s("estimated", item.s("scheduled"))) ?? .distantPast) > Date() else { return false }
            return words.isEmpty || "\(item.s("number")) \(item.s("city"))".lowercased().contains(words)
        }
    }

    private func choose(_ item: JSON) {
        let flight = item.s("kind") == "flight", arrival = item.s("direction") == "arrival"
        let hub = flight ? WebTransportView.airport : WebTransportView.station
        guard let at = webParseIso(item.s("estimated", item.s("scheduled"))) else { return }
        // Arrivée : 20 min pour sortir. Départ : 1 h 45 avant un vol, 40 min avant un train.
        // De 5 en 5 minutes, comme la roulette : plus tard à l'arrivée, plus tôt au départ.
        let wanted = at.addingTimeInterval((arrival ? 20 : flight ? -105 : -40) * 60).timeIntervalSince1970 / 300
        date = Date(timeIntervalSince1970: (arrival ? wanted.rounded(.up) : wanted.rounded(.down)) * 300)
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
        guard pickup != nil else { error = "Il manque le départ. Dites-nous d’où vous partez."; return }
        guard dropoff != nil else { error = "Il manque l’arrivée. Dites-nous où vous allez."; return }
        guard date.timeIntervalSinceNow >= 20 * 60 else { error = "C’est trop tôt. Réservez au moins 20 minutes à l’avance, ou partez tout de suite avec Voyager."; return }
        if let p = pickup, let d = dropoff { error = ""; quote = Quote(pickup: p, dropoff: d, date: date) }
    }

    private func book(_ trip: Quote, _ vehicle: String, _ payment: String, _ total: Double) async throws {
        let p = trip.pickup, d = trip.dropoff
        _ = try await NativeAPI.shared.call("POST", "/riders/me/scheduled-requests", body: [
            "kind": "transport", "pickupAddress": p.address, "dropoffAddress": d.address, "pickup": ["lat": p.lat, "lng": p.lng], "dropoff": ["lat": d.lat, "lng": d.lng],
            "transportType": transport?.s("kind", "flight") ?? "flight", "transportNumber": transport?.s("number", "RESERVATION") ?? "RESERVATION",
            "scheduledAt": ISO8601DateFormatter().string(from: trip.date), "vehicleType": vehicle, "paymentMethod": payment, "estimatedPrice": total,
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

/// Trajet dont on demande le prix (Réservation et Récurrents).
struct Quote: Identifiable {
    let id = UUID()
    let pickup: Place, dropoff: Place
    let date: Date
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
        Group {
            if let list = trips, list.isEmpty, error.isEmpty {
                // Aucun trajet : les trois questions occupent tout l'onglet.
                ZStack { WebTheme.riderPage.ignoresSafeArea(); NewTripForm { Task { await load() } } }.navigationBarHidden(true)
            } else {
                WebScreen(rider: true) {
                    if let list = trips { cards(list) }
                    else { WebTitle(text: "Trajets récurrents", rider: true); ProgressView().frame(maxWidth: .infinity) }
                }
            }
        }
        .task { await load() }
        .onSaved("/riders/me/scheduled-requests") { _ in Task { await load() } }
        .onChange(of: flow.tab) { if $0 == 3 { Task { await load() } } }
        .sheet(isPresented: $adding) {
            NavigationView {
                ZStack {
                    Theme.bg.ignoresSafeArea()
                    NewTripForm { adding = false; Task { await load() } }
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
                        RPLabel(text: "Les 7 prochains jours")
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

/// Nouveau trajet récurrent : une question par écran (quel trajet, quels jours, à quelle heure).
struct NewTripForm: View {
    let onSaved: () -> Void
    @State private var step = 0
    @State private var pickup: Place?
    @State private var dropoff: Place?
    /// Gamme choisie, ou « favorite » pour le chauffeur favori.
    @State private var choice = "economy"
    @State private var estimate: JSON?
    @State private var estimating = false
    @State private var days: Set<Int> = []
    @State private var time = NewTripForm.at(7, 30)
    @State private var back = false
    @State private var backTime = NewTripForm.at(16, 30)
    /// Roulette ouverte : « out », « back » ou aucune.
    @State private var wheel = "out"
    @State private var paying = false
    @State private var error = ""
    private let classes = [("economy", "Go", "car"), ("comfort", "Comfort", "star"), ("pet", "Pet", "pawprint"), ("xl", "XL", "person.2")]

    private static func at(_ hour: Int, _ minute: Int) -> Date {
        var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "Europe/Paris") ?? .current
        return c.date(bySettingHour: hour, minute: minute, second: 0, of: Date()) ?? Date()
    }
    private var favorite: JSON { estimate?.o("favorite") ?? [:] }
    private var hasFavorite: Bool { !favorite.s("id").isEmpty && favorite.has("fare") }
    private var favoriteName: String { favorite.s("name", "Favori").components(separatedBy: " ").first ?? "Favori" }
    private var routeKey: String { [pickup, dropoff].map { $0.map { "\($0.lat),\($0.lng)" } ?? "" }.joined(separator: ";") }
    private var chosenName: String { choice == "favorite" ? favoriteName : classes.first { $0.0 == choice }?.1 ?? "Go" }
    private var price: Double? {
        guard let found = estimate else { return nil }
        let fare = choice == "favorite" ? favorite.o("fare") : found.o("estimates").o(choice)
        return fare.has("total") ? fare.d("total") : nil
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                ForEach(0..<3, id: \.self) { i in
                    // Barre déjà passée : on y revient d'un appui.
                    Button { if i < step { go(i) } } label: {
                        Capsule().fill(i <= step ? Color.white : Color(sd: 0x2F2F33)).frame(height: 4).padding(.vertical, 10).contentShape(Rectangle())
                    }.buttonStyle(TapStyle()).disabled(i >= step).accessibilityLabel("Étape \(i + 1) sur 3")
                }
            }
            Text(["Quel trajet ?", "Quels jours ?", "À quelle heure ?"][step]).font(.system(size: 26, weight: .semibold)).foregroundColor(.white)
                .padding(.top, 14).padding(.bottom, 18)
            ScrollView(showsIndicators: false) {
                Group { if step == 0 { trip } else if step == 1 { week } else { hours } }.padding(.bottom, 12)
            }
            ErrorText(message: error)
            RPButton(title: step == 2 ? "Confirmer" : "Continuer") { next() }.padding(.top, 8)
        }
        .padding(.horizontal, 16).padding(.top, 6).padding(.bottom, 14)
        .task(id: routeKey) { await load() }
        .sheet(isPresented: $paying) {
            if let total = price {
                RecurringPaySheet(total: total, rides: days.count * (back ? 2 : 1)) { payment in try await save(payment, total) }
            }
        }
    }

    // MARK: 1. Quel trajet ?

    private var trip: some View {
        VStack(alignment: .leading, spacing: 16) {
            RPRoute(pickup: $pickup, dropoff: $dropoff, onError: { error = $0 })
            HStack(alignment: .top, spacing: 0) {
                if hasFavorite {
                    circle("favorite", favoriteName) {
                        WebAvatar(name: favorite.s("name"), url: favorite.s("avatar"))
                            .overlay(Circle().stroke(choice == "favorite" ? Color.white : Color.clear, lineWidth: 3))
                            .overlay(Image(systemName: "heart.fill").font(.system(size: 10, weight: .bold)).foregroundColor(.white)
                                .frame(width: 22, height: 22).background(Circle().fill(Color.black)).offset(x: 3, y: 3), alignment: .bottomTrailing)
                    }
                }
                ForEach(classes, id: \.0) { item in
                    circle(item.0, item.1) {
                        Image(systemName: item.2).font(.system(size: 20)).foregroundColor(choice == item.0 ? .black : .white).frame(width: 56, height: 56)
                            .background(Circle().fill(choice == item.0 ? Color.white : Theme.card))
                            .overlay(Circle().stroke(choice == item.0 ? Color.clear : Color(sd: 0x2F2F33), lineWidth: 1))
                    }
                }
            }
            if let total = price {
                HStack(alignment: .firstTextBaseline) {
                    Text("\(chosenName) · par course").font(.system(size: 15)).foregroundColor(Theme.muted)
                    Spacer()
                    Text(euro(total)).font(.system(size: 21, weight: .bold)).foregroundColor(.white).monospacedDigit()
                }.padding(.horizontal, 4)
            } else if estimating { ProgressView().tint(.white).frame(maxWidth: .infinity).padding(.vertical, 8) }
            if let route = estimate?.o("route"), let p = pickup, let d = dropoff {
                OfferMiniMap(offer: ["rideId": routeKey, "pickup": ["lat": p.lat, "lng": p.lng], "dropoff": ["lat": d.lat, "lng": d.lng], "routeGeometry": route["geometry"] ?? [Any]()], still: true)
                    .frame(height: 210).frame(maxWidth: .infinity)
                    .overlay(Text("\(minutesLabel(route.d("durationSeconds"))) · \(kmLabel(route.d("distanceMeters")).replacingOccurrences(of: ".", with: ","))")
                        .font(.system(size: 14, weight: .bold)).foregroundColor(.white).padding(.horizontal, 13).padding(.vertical, 8)
                        .background(RoundedRectangle(cornerRadius: 14).fill(Color.black)).padding(12), alignment: .bottomLeading)
                    .clipShape(RoundedRectangle(cornerRadius: 22))
                    .overlay(RoundedRectangle(cornerRadius: 22).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
            }
        }
    }

    private func circle<Mark: View>(_ id: String, _ name: String, @ViewBuilder _ mark: () -> Mark) -> some View {
        let icon = mark()
        return Button { choice = id } label: {
            VStack(spacing: 7) {
                icon
                Text(name).font(.system(size: 13, weight: .medium)).foregroundColor(choice == id ? .white : Theme.muted).lineLimit(1).minimumScaleFactor(0.8)
            }.frame(maxWidth: .infinity).contentShape(Rectangle())
        }.buttonStyle(TapStyle()).accessibilityLabel(id == "favorite" ? "\(name), votre chauffeur favori" : name)
    }

    // MARK: 2. Quels jours ?

    private var week: some View {
        VStack(spacing: 10) {
            ForEach(weekDays, id: \.0) { day in
                let on = days.contains(day.0)
                Button { if on { days.remove(day.0) } else { days.insert(day.0); error = "" } } label: {
                    HStack {
                        Text(upperFirst(day.2)).font(.system(size: 17, weight: on ? .semibold : .regular))
                        Spacer()
                        if on { Image(systemName: "checkmark").font(.system(size: 14, weight: .bold)) }
                    }
                    .foregroundColor(on ? .black : Theme.muted).padding(.horizontal, 20).frame(height: 56)
                    .background(RoundedRectangle(cornerRadius: 17).fill(on ? Color.white : Theme.card))
                    .overlay(RoundedRectangle(cornerRadius: 17).stroke(on ? Color.clear : Color(sd: 0x2F2F33), lineWidth: 1))
                    .contentShape(Rectangle())
                }.buttonStyle(TapStyle())
            }
        }
    }

    // MARK: 3. À quelle heure ?

    private var hours: some View {
        VStack(spacing: 0) {
            RPLine()
            hourRow("Départ", $time, "out")
            RPLine()
            HStack {
                Text("Retour").font(.system(size: 17)).foregroundColor(.white)
                Spacer()
                RPSwitch(on: back, label: "Ajouter le retour") {
                    withAnimation(.easeOut(duration: 0.2)) { back.toggle(); wheel = back ? "back" : "out" }
                    error = ""
                }
            }.frame(height: 62)
            RPLine()
            if back { hourRow("Départ du retour", $backTime, "back"); RPLine() }
        }
    }

    @ViewBuilder private func hourRow(_ name: String, _ date: Binding<Date>, _ id: String) -> some View {
        let open = wheel == id
        Button { withAnimation(.easeOut(duration: 0.2)) { wheel = open ? "" : id } } label: {
            HStack {
                Text(name).font(.system(size: 17)).foregroundColor(.white)
                Spacer()
                Text(webFormat(date.wrappedValue, "HH:mm")).font(.system(size: 19)).foregroundColor(open ? .white : Theme.muted).monospacedDigit()
            }.frame(height: 62).contentShape(Rectangle())
        }.buttonStyle(TapStyle())
        if open { ThinHour(date: date).frame(height: 180).frame(maxWidth: .infinity).clipped().padding(.bottom, 12) }
    }

    // MARK: Suite

    private func go(_ to: Int) { error = ""; withAnimation(.easeOut(duration: 0.2)) { step = to } }

    private func next() {
        if step == 0 {
            if pickup == nil { error = "Il manque le départ. Dites-nous d’où vous partez." }
            else if dropoff == nil { error = "Il manque l’arrivée. Dites-nous où vous allez." }
            else if price == nil { if !estimating { Task { await load() } } }
            else { go(1) }
        } else if step == 1 {
            if days.isEmpty { error = "Il manque les jours. Choisissez au moins un jour." } else { go(2) }
        } else if back && webFormat(backTime, "HH:mm") <= webFormat(time, "HH:mm") { error = "Le retour est trop tôt. Choisissez une heure après l’aller." }
        else { error = ""; paying = true }
    }

    private func load() async {
        estimate = nil
        guard let p = pickup, let d = dropoff else { estimating = false; return }
        let key = routeKey
        estimating = true; error = ""
        do {
            let res = try await NativeAPI.shared.call("POST", "/rides/estimate", body: ["pickup": ["lat": p.lat, "lng": p.lng], "dropoff": ["lat": d.lat, "lng": d.lng]])
            guard key == routeKey, !Task.isCancelled else { return }
            guard res.has("estimates") else { throw NativeError(message: res.s("error", "Prix indisponible. Réessayez.")) }
            estimate = res
            if choice == "favorite" && !hasFavorite { choice = "economy" }
        } catch {
            guard key == routeKey, !Task.isCancelled else { return }
            self.error = error.localizedDescription
        }
        estimating = false
    }

    private func save(_ payment: String, _ total: Double) async throws {
        guard let p = pickup, let d = dropoff else { return }
        var body: JSON = [
            "kind": "recurring", "label": String(shortAddress(d.address).prefix(30)), "weekdays": Array(days), "localTime": webFormat(time, "HH:mm"),
            "pickupAddress": p.address, "dropoffAddress": d.address, "pickup": ["lat": p.lat, "lng": p.lng], "dropoff": ["lat": d.lat, "lng": d.lng],
            "vehicleType": choice == "favorite" ? favorite.s("vehicleType", "economy") : choice, "favorite": choice == "favorite",
            "paymentMethod": payment, "estimatedPrice": total,
        ]
        if back { body["returnTime"] = webFormat(backTime, "HH:mm") }
        _ = try await NativeAPI.shared.call("POST", "/riders/me/scheduled-requests", body: body)
        paying = false
        onSaved()
    }
}

/// Dernier geste du trajet récurrent : espèces ou carte.
private struct RecurringPaySheet: View {
    let total: Double
    let rides: Int
    let onConfirm: (String) async throws -> Void
    @Environment(\.presentationMode) private var presentation
    @State private var payment = "cash"
    @State private var busy = false
    @State private var error = ""

    var body: some View {
        NavigationView {
            ZStack {
                Theme.bg.ignoresSafeArea()
                VStack(alignment: .leading, spacing: 16) {
                    HStack(alignment: .firstTextBaseline) {
                        Text("\(rides) course\(rides > 1 ? "s" : "") par semaine").font(.system(size: 15)).foregroundColor(Theme.muted)
                        Spacer()
                        Text("\(euro(total)) la course").font(.system(size: 19, weight: .bold)).foregroundColor(.white)
                    }
                    RPSegment(options: [("cash", "Espèces", "banknote"), ("card", "Carte", "creditcard")], value: $payment)
                    Text(payment == "card" ? "Prix estimé aujourd’hui. Votre carte est vérifiée 10 minutes avant le départ." : "Prix estimé aujourd’hui. Vous payez le chauffeur à la fin de la course.")
                        .font(.system(size: 13)).foregroundColor(Theme.muted)
                    ErrorText(message: error)
                    Spacer()
                    RPButton(title: "Enregistrer ce trajet", busy: busy) { save() }
                }.padding(16)
            }.sheetBar("Paiement") { presentation.wrappedValue.dismiss() }
        }
        .preferredColorScheme(.dark)
    }

    private func save() {
        guard !busy else { return }
        busy = true; error = ""
        Task {
            do { try await onConfirm(payment) } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

/// Roulette fine de l'iPhone, en heures de Paris, de 5 en 5 minutes.
private struct ThinHour: UIViewRepresentable {
    @Binding var date: Date
    func makeCoordinator() -> Coordinator { Coordinator() }
    func makeUIView(context: Context) -> UIDatePicker {
        let picker = UIDatePicker()
        picker.datePickerMode = .time
        picker.preferredDatePickerStyle = .wheels
        picker.locale = Locale(identifier: "fr_FR")
        picker.timeZone = TimeZone(identifier: "Europe/Paris")
        picker.minuteInterval = 5
        picker.overrideUserInterfaceStyle = .dark
        picker.setContentHuggingPriority(.defaultLow, for: .horizontal)
        picker.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        picker.addTarget(context.coordinator, action: #selector(Coordinator.changed(_:)), for: .valueChanged)
        return picker
    }
    func updateUIView(_ picker: UIDatePicker, context: Context) {
        context.coordinator.onChange = { date = $0 }
        if picker.date != date { picker.setDate(date, animated: false) }
    }
    final class Coordinator: NSObject {
        var onChange: (Date) -> Void = { _ in }
        @objc func changed(_ picker: UIDatePicker) { onChange(picker.date) }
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
    @Environment(\.tabVisible) private var tabVisible
    @State private var taps = 0
    @State private var lastTap = Date.distantPast
    @State private var logsOpen = false

    var body: some View {
        let u = user ?? session.user
        return WebScreen(rider: true, gap: 10, links: AnyView(Group {
            NavigationLink(destination: RiderAccountView(), tag: "account", selection: $push) { EmptyView() }
            NavigationLink(destination: BecomeDriverView(), tag: "become", selection: $push) { EmptyView() }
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
                .padding(.horizontal, 16).padding(.vertical, 10).frame(minHeight: 76)
                .background(Color(sd: 0x141416, alpha: 0.7))
                .clipShape(RoundedRectangle(cornerRadius: 20))
                .overlay(RoundedRectangle(cornerRadius: 20).stroke(WebTheme.cardLine, lineWidth: 1))
                .contentShape(Rectangle())
            }.buttonStyle(TapStyle())
            if session.canDrive { WebButton(title: "Passer en mode Chauffeur", icon: "arrow.left.arrow.right") { session.setDriverMode(true) } }
            // 5 appuis rapides : journal de l'app.
            Text("MON ESPACE").font(.system(size: 13, weight: .semibold)).tracking(1.3).foregroundColor(.white).padding(.top, 2)
                .onTapGesture {
                    let now = Date()
                    taps = now.timeIntervalSince(lastTap) < 1.2 ? taps + 1 : 1
                    lastTap = now
                    if taps >= 5 { taps = 0; logsOpen = true }
                }
                .sheet(isPresented: $logsOpen) { AppLogView() }
            ErrorText(message: error)
            // L’administration n’est accessible que depuis un navigateur (jamais dans l’appli).
            VStack(spacing: 7) {
                if user != nil && !session.canDrive && u.s("role") != "driver" {
                    MenuCard("car", "Devenir chauffeur", "Rejoindre StrasDrive", highlighted: true) { push = "become" }
                }
                MenuCard("clock.arrow.circlepath", "Mes courses", "Historique et reçus") { push = "rides" }
                MenuCard("creditcard", "Portefeuille", "Cartes et paiements") { push = "wallet" }
                // Visible seulement quand il y a quelque chose à payer.
                if due > 0 { MenuCard("exclamationmark.circle", "Solde à régulariser", "\(euro(due)) à payer", danger: true) { push = "debts" } }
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
                    .foregroundColor(Color(sd: 0xFF5C5C)).padding(.horizontal, 36).padding(.vertical, 11)
                    .background(Capsule().fill(Color(sd: 0xFF5C5C, alpha: 0.10)))
                    .overlay(Capsule().stroke(Color(sd: 0xFF5C5C, alpha: 0.35), lineWidth: 1))
                }.buttonStyle(TapStyle())
                Spacer()
            }.padding(.top, 2)
        }
        // Relu à chaque retour sur le menu : nom, photo et note à jour.
        .onSaved("/users/me") { _ in Task { if let res = try? await NativeAPI.shared.call("GET", "/users/me?view=rider") { user = res.o("user") } } }
        .task(id: push) {
            guard push == nil else { return }
            if let res = try? await NativeAPI.shared.call("GET", "/riders/me/debts") { due = res.a("debts").reduce(0.0) { $0 + $1.d("dueCents") } / 100 }
            do { user = try await NativeAPI.shared.call("GET", "/users/me?view=rider").o("user"); error = "" } catch { if user == nil { self.error = error.localizedDescription } }
        }
        // Onglet quitté : au retour, c'est toujours le menu lui-même.
        .onChange(of: tabVisible) { if !$0 { push = nil } }
        .alert(isPresented: $confirmSignOut) {
            Alert(title: Text("Se déconnecter ?"), primaryButton: .destructive(Text("Se déconnecter")) { session.signOut() }, secondaryButton: .cancel(Text("Annuler")))
        }
    }

    private func web(_ page: String) { AppPage.open("https://strasdrive.fr/\(page)") }
}

/// Mon profil (client et chauffeur) : photo, nom, chiffres du client, puis les informations à toucher pour les modifier.
struct RiderAccountView: View {
    var mode = "rider"
    @EnvironmentObject var session: Session
    @State private var user: JSON?
    @State private var info: JSON = [:]
    @State private var ready = false
    @State private var blocked = ""
    @State private var error = ""
    @State private var notice = ""
    @State private var sheet: AccountSheet?
    @State private var uploading = false

    enum AccountSheet: String, Identifiable { case name, phone, email, photo, reason; var id: String { rawValue } }
    @State private var reason = ""

    private var pending: Bool { info.o("photoRequest").s("status") == "pending" }

    var body: some View {
        Screen("Mon profil") {
            ErrorText(message: error)
            if let u = user { content(u) } else if error.isEmpty { ProgressView().tint(.white).frame(maxWidth: .infinity) }
        }
        // Tâche indépendante de l'écran : un rafraîchissement de la page ne coupe pas la lecture.
        .onAppear { Task { await load() } }
        .sheet(item: $sheet) { kind in
            switch kind {
            case .photo: PhotoPicker { data in sheet = nil; if let image = UIImage(data: data) { upload(image) } }
            case .reason: PhotoReasonSheet(reasons: info["reasons"] as? [String] ?? []) { picked in
                reason = picked; sheet = nil
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { sheet = .photo }
            }
            case .name: NameSheet(name: user?.s("name") ?? "", locked: info.b("locked")) { try await patch(["name": $0], "Nom enregistré.") }
            case .phone: PhoneSheet(phone: user?.s("phone") ?? "", verified: info.b("phoneVerified")) { try await patch(["phone": $0, "phoneVerificationId": $1], "Numéro vérifié.") }
            case .email: EmailSheet { sheet = nil; notice = "Adresse e-mail changée."; Task { await load() } }
            }
        }
    }

    @ViewBuilder private func content(_ u: JSON) -> some View {
        HStack(spacing: 15) {
            Button(action: touchPhoto) {
                ZStack(alignment: .bottomTrailing) {
                    WebAvatar(name: u.s("name"), url: u.s("avatar"), size: 68)
                    Group {
                        if uploading { ProgressView().tint(.black).scaleEffect(CGFloat(0.6)) } else { Image(systemName: "camera.fill").font(.system(size: 11)).foregroundColor(.black) }
                    }
                    .frame(width: 27, height: 27).background(Circle().fill(Color.white)).overlay(Circle().stroke(Theme.bg, lineWidth: 3)).offset(x: 4, y: 2)
                }
            }.buttonStyle(TapStyle()).disabled(uploading).accessibilityLabel(info.b("locked") ? "Demander un changement de photo" : "Changer la photo")
            VStack(alignment: .leading, spacing: 4) {
                Text(u.s("name")).font(.system(size: 20, weight: .bold)).foregroundColor(.white).fixedSize(horizontal: false, vertical: true)
                Text("Membre depuis \(webFormatIso(u.s("createdAt"), "MMMM yyyy"))").font(.system(size: 14.5)).foregroundColor(Theme.muted)
            }.frame(maxWidth: .infinity, alignment: .leading)
        }
        if pending { DPNote(text: "Nouvelle photo en cours de vérification.") }
        if !notice.isEmpty { Text(notice).font(.system(size: 14.5)).foregroundColor(Theme.ok).fixedSize(horizontal: false, vertical: true) }
        if !info.o("refused").s("note").isEmpty {
            Text("\(info.o("refused").s("kind") == "photo" ? "Nouvelle photo refusée" : "À corriger") : \(info.o("refused").s("note"))").font(.system(size: 14.5)).foregroundColor(Theme.danger).fixedSize(horizontal: false, vertical: true)
        }
        if !blocked.isEmpty { DPNote(text: "Vérifications indisponibles : \(blocked)") }
        if mode == "rider" {
            HStack(spacing: 9) {
                figure(String(format: "%.2f", u.o("rating").d("average", 5)).replacingOccurrences(of: ".", with: ","), "Note")
                figure(ready ? "\(info.i("rides"))" : "—", "Courses")
            }
        }
        RPBox {
            row("person", "Nom", u.s("name"), info.b("locked") ? true : nil, locked: info.b("locked")) { sheet = .name }
            RPLine()
            row("phone", "Téléphone", u.s("phone"), ready ? info.b("phoneVerified") : nil) { sheet = .phone }
            RPLine()
            row("envelope", "E-mail", info.s("email", u.s("email")), ready ? info.b("emailVerified") : nil) { sheet = .email }
        }
    }

    private func figure(_ value: String, _ name: String) -> some View {
        VStack(spacing: 2) {
            Text(value).font(.system(size: 19, weight: .bold)).foregroundColor(.white)
            Text(name).font(.system(size: 12.5)).foregroundColor(Theme.muted)
        }
        .frame(maxWidth: .infinity).padding(.vertical, 12)
        .background(RoundedRectangle(cornerRadius: 16).fill(Theme.card)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }

    private func row(_ icon: String, _ label: String, _ value: String, _ verified: Bool?, locked: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 13) {
                RPIcon(icon: icon)
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 8) {
                        Text(label).foregroundColor(Theme.muted)
                        if let ok = verified, !value.isEmpty { Text(ok ? "Vérifié" : "À vérifier").fontWeight(.semibold).foregroundColor(ok ? Theme.ok : Theme.warning) }
                    }.font(.system(size: 13))
                    Text(value.isEmpty ? "Ajouter" : value).font(.system(size: 16, weight: .semibold)).foregroundColor(.white).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                }.frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: locked ? "lock.fill" : "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundColor(Theme.muted)
            }.padding(.vertical, 11).contentShape(Rectangle())
        }.buttonStyle(TapStyle())
    }

    private func touchPhoto() {
        if pending { return }
        reason = ""; notice = ""
        sheet = info.b("locked") ? .reason : .photo
    }

    private func load() async {
        do {
            // Le profil s'affiche même si les vérifications ne répondent pas.
            user = try await NativeAPI.shared.call("GET", "/users/me?view=\(mode)").o("user")
            error = ""
            do {
                info = try await NativeAPI.shared.call("GET", "/users/me/identity")
                ready = true; blocked = ""
            } catch {
                // La raison reste visible : une panne cachée ne se répare pas.
                blocked = error.localizedDescription
                AppLog.log("profil : vérifications refusées : \(error.localizedDescription) [\((error as? NativeError)?.code ?? "")]", level: "error")
            }
        } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    }

    private func patch(_ body: JSON, _ message: String) async throws {
        let res = try await NativeAPI.shared.call("PATCH", "/users/me?view=\(mode)", body: body)
        if res.has("user") { user = res.o("user") }
        sheet = nil; notice = message
        await session.refreshUser(); await load()
    }

    private func upload(_ image: UIImage) {
        uploading = true; error = ""; notice = ""
        let side = min(image.size.width, image.size.height)
        let format = UIGraphicsImageRendererFormat(); format.scale = 1
        let square = UIGraphicsImageRenderer(size: CGSize(width: 256, height: 256), format: format).image { ctx in
            UIColor.white.setFill(); ctx.fill(CGRect(x: 0, y: 0, width: 256, height: 256))
            let scale = 256 / side
            image.draw(in: CGRect(x: -(image.size.width - side) / 2 * scale, y: -(image.size.height - side) / 2 * scale, width: image.size.width * scale, height: image.size.height * scale))
        }
        guard let data = square.jpegData(compressionQuality: 0.82) else { uploading = false; return }
        var body: JSON = ["avatar": "data:image/jpeg;base64," + data.base64EncodedString()]
        if !reason.isEmpty { body["reason"] = reason }
        Task {
            do {
                let res = try await NativeAPI.shared.call("POST", "/users/me/avatar", body: body)
                notice = res.s("avatar").isEmpty ? "Demande envoyée. Votre photo actuelle reste affichée en attendant." : "Photo mise à jour."
                await session.refreshUser(); await load()
            } catch { self.error = error.localizedDescription }
            uploading = false
        }
    }
}

/// Fond, titre et croix communs aux petites fenêtres du profil.
private struct AccountPanel<Content: View>: View {
    let title: String
    let content: Content
    @Environment(\.presentationMode) private var presentation
    init(_ title: String, @ViewBuilder _ content: () -> Content) { self.title = title; self.content = content() }
    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    HStack { Text(title).font(.system(size: 21, weight: .bold)).foregroundColor(.white); Spacer(); CloseX { presentation.wrappedValue.dismiss() } }
                    content
                }.padding(18)
            }
        }.preferredColorScheme(.dark)
    }
}

private struct NameSheet: View {
    let name: String
    let locked: Bool
    let save: (String) async throws -> Void
    @State private var text = ""
    @State private var busy = false
    @State private var error = ""
    var body: some View {
        AccountPanel("Nom et prénom") {
            if locked {
                Text("Votre nom est validé et ne peut plus être changé. En cas d’erreur ou de changement officiel, écrivez à l’assistance.").font(.system(size: 16)).foregroundColor(.white).fixedSize(horizontal: false, vertical: true)
            } else {
                Field(title: "Nom et prénom", text: $text)
                Text("Mettez votre vrai nom : il ne pourra plus être changé une fois validé.").font(.system(size: 14)).foregroundColor(Theme.muted).fixedSize(horizontal: false, vertical: true)
                ErrorText(message: error)
                RPButton(title: "Enregistrer", busy: busy) {
                    busy = true; error = ""
                    Task { do { try await save(text) } catch { self.error = error.localizedDescription }; busy = false }
                }.disabled(busy || text.trimmingCharacters(in: .whitespaces).count < 2)
            }
        }.onAppear { text = name }
    }
}

private struct PhoneSheet: View {
    let phone: String
    let verified: Bool
    let save: (String, String) async throws -> Void
    @State private var text = ""
    @State private var error = ""
    var body: some View {
        AccountPanel("Téléphone") {
            Field(title: "Téléphone mobile", text: $text, keyboard: .phonePad)
            if verified && text == phone {
                Text("Ce numéro est vérifié. Tapez-en un autre pour le changer.").font(.system(size: 14)).foregroundColor(Theme.muted)
            } else {
                PhoneCodeView(phone: text) { proof in
                    if proof.isEmpty { return }
                    let number = text
                    Task { do { try await save(number, proof) } catch { self.error = error.localizedDescription } }
                }
            }
            ErrorText(message: error)
        }.onAppear { text = phone }
    }
}

private struct EmailSheet: View {
    let done: () -> Void
    @State private var email = ""
    var body: some View {
        AccountPanel("Adresse e-mail") {
            Field(title: "Nouvelle adresse e-mail", text: $email, keyboard: .emailAddress)
            CodeView(sendTitle: "Recevoir le code par e-mail", ready: email.contains("@"), send: {
                try await NativeAPI.shared.call("POST", "/users/me/email/send", body: ["email": email.trimmingCharacters(in: .whitespaces)]).s("id")
            }, verify: { id, code in
                _ = try await NativeAPI.shared.call("POST", "/users/me/email/verify", body: ["id": id, "code": code])
                done()
            }).id(email)
        }
    }
}

private struct PhotoReasonSheet: View {
    let reasons: [String]
    let next: (String) -> Void
    @State private var picked = ""
    var body: some View {
        AccountPanel("Changer de photo") {
            Text("Votre photo est validée. Vous pouvez demander un changement si votre apparence a beaucoup changé.").font(.system(size: 15.5)).foregroundColor(.white).fixedSize(horizontal: false, vertical: true)
            RPBox {
                ForEach(Array(reasons.enumerated()), id: \.offset) { i, item in
                    if i > 0 { RPLine() }
                    Button { picked = item } label: {
                        HStack {
                            Text(item).font(.system(size: 16, weight: .semibold)).foregroundColor(.white)
                            Spacer()
                            Image(systemName: picked == item ? "largecircle.fill.circle" : "circle").font(.system(size: 20)).foregroundColor(picked == item ? .white : Color(sd: 0x55585F))
                        }.frame(minHeight: 54).contentShape(Rectangle())
                    }.buttonStyle(TapStyle())
                }
            }
            RPButton(title: "Choisir la nouvelle photo") { next(picked) }.disabled(picked.isEmpty).opacity(picked.isEmpty ? 0.5 : 1)
        }
    }
}
