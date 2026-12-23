import SwiftUI
import CoreLocation

// MARK: - Espace flotte (gérant d'une société VTC) : les 9 pages du site, en natif

enum FleetAPI {
    /// Actions de gestion (invitations, véhicules, attributions).
    static func fleet(_ action: String, _ payload: JSON = [:]) async throws -> JSON {
        try await NativeAPI.shared.call("POST", "/fleet", body: ["action": action, "payload": payload]).o("result")
    }
    /// Bureau : documents, messages, limite espèces.
    static func desk(_ action: String, _ payload: JSON = [:]) async throws -> JSON {
        try await NativeAPI.shared.call("POST", "/fleet", body: ["desk": true, "action": action, "payload": payload]).o("result")
    }
    /// Relevé par chauffeur sur une période.
    static func report(from: String, to: String) async throws -> [JSON] {
        try await NativeAPI.shared.call("POST", "/fleet", body: ["desk": true, "action": "report", "payload": ["from": from, "to": to]]).a("result")
    }
}

private typealias FleetAct = (_ action: String, _ payload: JSON, _ done: @escaping () -> Void) -> Void

private let fleetDocs = ["Assurance professionnelle", "Registre VTC", "Justificatif d’entreprise"]
private let fleetAlerts = ["À déposer", "Refusé", "Expiré", "Expire bientôt"]

private let parisFormatter: DateFormatter = {
    let f = DateFormatter()
    f.calendar = Calendar(identifier: .gregorian)
    f.timeZone = TimeZone(identifier: "Europe/Paris")
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyy-MM-dd"
    return f
}()
private func dayText(_ date: Date) -> String { parisFormatter.string(from: date) }
private func parisDay(_ plus: Int = 0) -> String { dayText(Date().addingTimeInterval(Double(plus) * 86_400)) }
private func frenchDay(_ day: String) -> String {
    let p = day.prefix(10).split(separator: "-")
    return p.count == 3 ? "\(p[2])/\(p[1])/\(p[0])" : day
}
private func contains(_ text: String, _ query: String) -> Bool {
    let q = query.trimmingCharacters(in: .whitespaces)
    return q.isEmpty || text.range(of: q, options: [.caseInsensitive, .diacriticInsensitive]) != nil
}
private func hoursText(_ h: Double) -> String { String(format: "%.1f", h).replacingOccurrences(of: ".", with: ",") }

private func fleetDocState(_ d: JSON?) -> String {
    guard let d, !d.isEmpty else { return "À déposer" }
    let expiry = d.s("expiry")
    if d.s("review") == "Refusé" { return "Refusé" }
    if !expiry.isEmpty && expiry < parisDay() { return "Expiré" }
    if !expiry.isEmpty && expiry <= parisDay(30) { return "Expire bientôt" }
    return d.s("review", "En attente")
}

private enum FleetPage: String, CaseIterable, Identifiable {
    case home = "Accueil", map = "Carte en direct", drivers = "Chauffeurs", vehicles = "Véhicules", revenue = "Revenus"
    case stats = "Performances", news = "Messagerie", documents = "Documents", account = "Compte société"
    var id: String { rawValue }
    var icon: String {
        switch self {
        case .home: return "square.grid.2x2"
        case .map: return "mappin.and.ellipse"
        case .drivers: return "person.2"
        case .vehicles: return "car"
        case .revenue: return "creditcard"
        case .stats: return "chart.bar"
        case .news: return "envelope"
        case .documents: return "doc.text"
        case .account: return "gearshape"
        }
    }
    var section: String {
        switch self {
        case .home, .map: return "Pilotage"
        case .drivers, .vehicles: return "Équipe"
        case .revenue, .stats: return "Argent"
        case .news, .documents, .account: return "Société"
        }
    }
    var subtitle: String {
        switch self {
        case .home: return "L’activité de votre flotte en temps réel"
        case .map: return "Position de vos chauffeurs en ligne"
        case .drivers: return "Invitez, suivez et gérez vos chauffeurs"
        case .vehicles: return "Votre parc et les attributions"
        case .revenue: return "Montants TTC, TVA 10 % et revenus des chauffeurs"
        case .stats: return "Courses et heures en ligne par chauffeur ou véhicule"
        case .news: return "Messages de StrasDrive"
        case .documents: return "Pièces obligatoires de la société et leurs échéances"
        case .account: return "Informations et accès de votre compte"
        }
    }
    /// Même blanc pour toutes les rubriques, comme dans le reste de l'app.
    var accent: Color { Theme.accent }
}

private struct FleetPill: View {
    let text: String
    let color: Color
    var body: some View {
        Text(text).font(.system(size: 11.5, weight: .semibold)).foregroundColor(color)
            .padding(.horizontal, 10).padding(.vertical, 4)
            .background(color.opacity(0.14)).clipShape(Capsule())
    }
}

private struct FleetHeading: View {
    let text: String
    var body: some View { Text(text).font(.system(size: 17, weight: .semibold)).foregroundColor(Theme.text) }
}

private struct FleetNote: View {
    let text: String
    var body: some View { Text(text).font(.system(size: 13.5)).foregroundColor(Theme.muted).frame(maxWidth: .infinity, alignment: .leading) }
}

private struct FleetLoading: View {
    var body: some View { ProgressView().progressViewStyle(CircularProgressViewStyle(tint: Theme.accent)).padding(40) }
}

/// Indicateur du haut de page (mêmes chiffres que sur le site).
private struct FleetKpi: View {
    let label: String
    let value: String
    let hint: String
    var tap: (() -> Void)? = nil
    var body: some View {
        Button { tap?() } label: {
            VStack(alignment: .leading, spacing: 4) {
                Text(label).font(.system(size: 12.5, weight: .semibold)).foregroundColor(Theme.muted).lineLimit(2)
                Text(value).font(.system(size: 22, weight: .bold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.6)
                Text(hint).font(.system(size: 11.5)).foregroundColor(Theme.muted).lineLimit(2)
            }
            .frame(maxWidth: .infinity, minHeight: 78, alignment: .topLeading).padding(13)
            .background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 16))
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.line, lineWidth: 1))
        }.buttonStyle(TapStyle()).disabled(tap == nil)
    }
}

private struct FleetKpis<Content: View>: View {
    @ViewBuilder let content: Content
    var body: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) { content }
    }
}

private struct FleetChoice: View {
    let title: String
    let options: [String]
    @Binding var value: String
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if !title.isEmpty { Text(title).font(.system(size: 13.5, weight: .semibold)).foregroundColor(Theme.muted) }
            Menu {
                ForEach(options, id: \.self) { o in Button(o) { value = o } }
            } label: {
                HStack {
                    Text(value.isEmpty ? "Choisir" : value).foregroundColor(value.isEmpty ? Theme.muted : Theme.text)
                    Spacer()
                    Image(systemName: "chevron.down").font(.system(size: 12, weight: .semibold)).foregroundColor(Theme.muted)
                }
                .font(.system(size: 15.2)).padding(.horizontal, 16).frame(minHeight: 48)
                .background(Theme.raised).clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.line, lineWidth: 1.5))
            }
        }
    }
}

private struct FleetPeriod: View {
    @Binding var from: Date
    @Binding var to: Date
    var body: some View {
        Card {
            VStack(spacing: 8) {
                DatePicker("Du", selection: $from, in: ...to, displayedComponents: .date)
                DatePicker("Au", selection: $to, in: from..., displayedComponents: .date)
            }
            .foregroundColor(Theme.text).environment(\.locale, Locale(identifier: "fr_FR"))
        }
    }
}

/// Seul un véhicule validé par StrasDrive peut être choisi. Sans statut : base pas encore mise à jour.
private func usable(_ v: JSON) -> Bool { ["", "approved"].contains(v.s("status")) }

/// Photos ajoutées par StrasDrive à la validation.
struct VehiclePhotos: View {
    let vehicle: JSON
    private var urls: [URL] {
        guard vehicle.s("status") == "approved" else { return [] }
        return ((vehicle["photos"] as? [String]) ?? []).compactMap { URL(string: $0) }
    }
    var body: some View {
        if urls.isEmpty {
            VStack(spacing: 8) {
                Image(systemName: "car.fill").font(.system(size: 34))
                Text("Photos ajoutées à la validation").font(.system(size: 13))
            }
            .foregroundColor(Theme.muted).frame(maxWidth: .infinity).frame(height: 120)
        } else {
            TabView {
                ForEach(urls, id: \.self) { url in
                    // La zone fixe la taille ; la photo la remplit sans déborder.
                    Color.clear
                        .overlay(AsyncImage(url: url) { $0.resizable().scaledToFill() } placeholder: { ProgressView() })
                        .clipShape(RoundedRectangle(cornerRadius: 14))
                }
            }
            .tabViewStyle(.page(indexDisplayMode: urls.count > 1 ? .always : .never))
            .frame(height: 200)
            .accessibilityLabel("Photos : \(vehicle.s("model"))")
        }
    }
}

// MARK: - Coque : en-tête, page, barre d'onglets et menu complet

struct FleetSpaceView: View {
    @EnvironmentObject var session: Session
    @State private var page = FleetPage.home
    @State private var filter = "Tous"
    @State private var fleet: JSON?
    @State private var desk: JSON?
    @State private var error = ""
    @State private var notice = ""
    @State private var busy = false
    @State private var menu = false
    @State private var failures = 0

    private var name: String {
        let n = fleet?.s("name") ?? ""
        return n.isEmpty ? session.user.s("fleetName", "Ma flotte") : n
    }

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(spacing: 14) {
                    VStack(alignment: .leading, spacing: 5) {
                        Text(name).font(.system(size: 13, weight: .semibold)).foregroundColor(Theme.accent)
                        Label(page.section.uppercased(), systemImage: page.icon).font(.system(size: 11.5, weight: .bold)).foregroundColor(page.accent)
                        Text(page.rawValue).font(.system(size: 30, weight: .bold)).foregroundColor(.white)
                        Text(page.subtitle).font(.system(size: 14.5)).foregroundColor(Theme.muted)
                    }.frame(maxWidth: .infinity, alignment: .leading)
                    ErrorText(message: error)
                    if !notice.isEmpty { Text(notice).font(.system(size: 14)).foregroundColor(Theme.ok).frame(maxWidth: .infinity, alignment: .leading) }
                    if let f = fleet { content(f) } else { FleetLoading() }
                }
                .padding(.horizontal, 16).padding(.top, 18).padding(.bottom, 32)
            }
            .id(page)
            tabs
        }
        .background(Theme.bg.ignoresSafeArea())
        .sheet(isPresented: $menu) { menuSheet }
        .task {
            while !Task.isCancelled {
                await refresh()
                try? await Task.sleep(nanoseconds: 15_000_000_000)
            }
        }
    }

    @ViewBuilder private func content(_ f: JSON) -> some View {
        switch page {
        case .home: FleetHomePage(fleet: f, desk: desk, go: go)
        case .map: FleetMapPage(fleet: f)
        case .drivers: FleetDriversPage(fleet: f, busy: busy, filter: $filter, act: act)
        case .vehicles: FleetVehiclesPage(fleet: f, busy: busy, filter: $filter, act: act)
        case .revenue: FleetReportPage(stats: false, fleetName: f.s("name"), desk: $desk)
        case .stats: FleetReportPage(stats: true, fleetName: f.s("name"), desk: $desk)
        case .news: FleetNewsPage(desk: $desk)
        case .documents: FleetDocumentsPage(desk: $desk)
        case .account:
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    FleetHeading(text: f.s("name"))
                    FleetNote(text: "\(f.a("drivers").filter { $0.b("accepted") }.count) chauffeur(s) · \(f.a("vehicles").count) véhicule(s)")
                    Button("Contacter l’assistance") { AppPage.open("https://strasdrive.fr/contact") }.buttonStyle(GoldButtonStyle(filled: false))
                    Button("Se déconnecter") { session.signOut() }.buttonStyle(GoldButtonStyle(filled: false, danger: true))
                }
            }
        }
    }

    private var tabs: some View {
        HStack(spacing: 0) {
            tab("Accueil", FleetPage.home.icon, page == .home) { go(.home, "Tous") }
            tab("Équipe", FleetPage.drivers.icon, page == .drivers) { go(.drivers, "Tous") }
            tab("Autos", FleetPage.vehicles.icon, page == .vehicles) { go(.vehicles, "Tous") }
            tab("Revenus", FleetPage.revenue.icon, page == .revenue) { go(.revenue, "Tous") }
            tab("Plus", "square.grid.2x2.fill", ![.home, .drivers, .vehicles, .revenue].contains(page)) { menu = true }
        }
        .padding(.top, 8).padding(.bottom, 4)
        .background(Theme.card.ignoresSafeArea(edges: .bottom))
        .overlay(Rectangle().fill(Theme.line).frame(height: 1), alignment: .top)
    }

    private func tab(_ title: String, _ icon: String, _ on: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 4) {
                Image(systemName: icon).font(.system(size: 18))
                Text(title).font(.system(size: 11, weight: .semibold))
            }
            .foregroundColor(on ? Theme.accent : Theme.muted).frame(maxWidth: .infinity, minHeight: 46).contentShape(Rectangle())
        }.buttonStyle(TapStyle())
    }

    private var menuSheet: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(name).font(.system(size: 20, weight: .bold)).foregroundColor(.white)
                    Spacer()
                    CloseX { menu = false }
                }.padding(.bottom, 8)
                ForEach(["Pilotage", "Équipe", "Argent", "Société"], id: \.self) { section in
                    Text(section).font(.system(size: 13)).foregroundColor(Theme.muted).padding(.top, 10)
                    ForEach(FleetPage.allCases.filter { $0.section == section }) { p in
                        Button { go(p, "Tous") } label: {
                            Label(p.rawValue, systemImage: p.icon).font(.system(size: 16.5, weight: .medium))
                                .foregroundColor(p == page ? p.accent : Theme.text)
                                .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading).padding(.horizontal, 14)
                                .background(p == page ? p.accent.opacity(0.14) : Color.clear).clipShape(RoundedRectangle(cornerRadius: 12))
                                .contentShape(Rectangle())
                        }.buttonStyle(TapStyle())
                    }
                }
            }.padding(20)
        }
        .background(Theme.bg.ignoresSafeArea())
    }

    private func go(_ next: FleetPage, _ selected: String) {
        page = next; filter = selected; menu = false; error = ""; notice = ""
    }

    private func refresh() async {
        do {
            let latest = try await FleetAPI.fleet("view")
            if !busy { fleet = latest }
            desk = try await FleetAPI.desk("view")
            if failures > 0 { error = "" }
            failures = 0
        } catch {
            if Task.isCancelled || (error as? NativeError)?.code == "CANCELLED" { return }
            // Une seule coupure de quelques secondes ne mérite pas de message rouge : les chiffres restent affichés.
            failures += 1
            if failures > 1 || fleet == nil { self.error = error.localizedDescription }
        }
    }

    private func act(_ action: String, _ payload: JSON, _ done: @escaping () -> Void) {
        guard !busy else { return }
        busy = true; error = ""; notice = ""
        Task {
            do { let result = try await FleetAPI.fleet(action, payload); fleet = result; notice = result.s("notice"); done() }
            catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

// MARK: - Accueil

private struct FleetHomePage: View {
    let fleet: JSON
    let desk: JSON?
    let go: (FleetPage, String) -> Void
    var body: some View {
        let drivers = fleet.a("drivers"), vehicles = fleet.a("vehicles"), today = fleet.o("today")
        let files = desk?.a("files") ?? []
        let alerts = fleetDocs.filter { k in fleetAlerts.contains(fleetDocState(files.first { $0.s("kind") == k })) }.count
        FleetKpis {
            FleetKpi(label: "Revenus chauffeurs aujourd’hui", value: euro(today.d("net")), hint: "\(today.i("count")) course(s) terminée(s)") { go(.revenue, "Tous") }
            FleetKpi(label: "En ligne", value: "\(drivers.filter { $0.b("online") }.count)", hint: "Chauffeurs disponibles") { go(.drivers, "En ligne") }
            FleetKpi(label: "Hors ligne", value: "\(drivers.filter { $0.b("accepted") && !$0.b("online") }.count)", hint: "Chauffeurs de la flotte") { go(.drivers, "Hors ligne") }
            FleetKpi(label: "Véhicules libres", value: "\(vehicles.filter { !$0.b("taken") && usable($0) }.count)", hint: "Sur \(vehicles.count) véhicule(s)") { go(.vehicles, "Disponibles") }
        }
        Card {
            VStack(alignment: .leading, spacing: 4) {
                FleetHeading(text: "À suivre")
                follow("Documents à compléter ou renouveler", desk == nil ? "…" : "\(alerts)") { go(.documents, "Tous") }
                follow("Invitations en attente", "\(drivers.filter { !$0.b("accepted") }.count)") { go(.drivers, "Invitations") }
                follow("Messages non lus", desk == nil ? "…" : "\((desk?.a("news") ?? []).filter { $0.s("read_at").isEmpty }.count)") { go(.news, "Tous") }
            }
        }
    }
    private func follow(_ title: String, _ value: String, _ tap: @escaping () -> Void) -> some View {
        Button(action: tap) { Row(title: title, value: value).padding(.vertical, 9).contentShape(Rectangle()) }.buttonStyle(TapStyle())
    }
}

// MARK: - Carte en direct

private struct FleetMapPage: View {
    let fleet: JSON
    @State private var query = ""
    var body: some View {
        let cars = fleet.a("vehicles")
        let plate: (JSON) -> String = { d in cars.first { $0.s("driver") == d.s("id") }?.s("plate") ?? "" }
        let located = fleet.a("drivers").filter { $0.b("online") && $0.o("location").has("lat") && contains($0.s("name") + " " + plate($0), query) }
        Field(title: "Nom du chauffeur ou plaque", text: $query)
        MapPane(pins: located.map { d in
            MapPin(title: d.s("name"), coordinate: CLLocationCoordinate2D(latitude: d.o("location").d("lat"), longitude: d.o("location").d("lng")),
                   tint: MapMark.green)
        }).frame(height: 420).clipShape(RoundedRectangle(cornerRadius: 20))
        FleetNote(text: "\(located.count) chauffeur(s) localisé(s)")
        ForEach(Array(located.enumerated()), id: \.offset) { _, d in
            Card { Row(title: d.s("name", "Chauffeur"), value: plate(d).isEmpty ? "Sans véhicule" : plate(d)) }
        }
    }
}

// MARK: - Chauffeurs

private struct FleetDriversPage: View {
    let fleet: JSON
    let busy: Bool
    @Binding var filter: String
    let act: FleetAct
    @State private var email = ""
    @State private var query = ""
    @State private var confirm: JSON?
    @State private var docsOf: DriverPick?

    var body: some View {
        let vehicles = fleet.a("vehicles"), all = fleet.a("drivers")
        let car: (JSON) -> JSON? = { d in vehicles.first { $0.s("driver") == d.s("id") } }
        let shown = all.filter { d in
            guard contains(d.s("name") + " " + (car(d)?.s("plate") ?? ""), query) else { return false }
            switch filter {
            case "En ligne": return d.b("online")
            case "Hors ligne": return d.b("accepted") && !d.b("online")
            case "Sans véhicule": return d.b("accepted") && car(d) == nil
            case "Invitations": return !d.b("accepted")
            default: return true
            }
        }
        FleetKpis {
            FleetKpi(label: "Chauffeurs", value: "\(all.filter { $0.b("accepted") }.count)", hint: "Membres de la flotte") { filter = "Tous" }
            FleetKpi(label: "En ligne", value: "\(all.filter { $0.b("online") }.count)", hint: "Disponibles en ce moment") { filter = "En ligne" }
            FleetKpi(label: "Invitations", value: "\(all.filter { !$0.b("accepted") }.count)", hint: "En attente de réponse") { filter = "Invitations" }
            FleetKpi(label: "Sans véhicule", value: "\(all.filter { $0.b("accepted") && car($0) == nil }.count)", hint: "À équiper") { filter = "Sans véhicule" }
        }
        Card {
            VStack(alignment: .leading, spacing: 10) {
                FleetHeading(text: "Inviter un chauffeur")
                Field(title: "E-mail de son compte chauffeur StrasDrive", text: $email, keyboard: .emailAddress)
                Button("Envoyer l’invitation") { act("invite", ["email": email.trimmingCharacters(in: .whitespaces)]) { email = "" } }
                    .buttonStyle(GoldButtonStyle()).disabled(busy || !email.contains("@"))
                FleetNote(text: "Il reçoit une notification et un e-mail pour accepter ou refuser.")
            }
        }
        Field(title: "Nom ou immatriculation", text: $query)
        FleetChoice(title: "", options: ["Tous", "En ligne", "Hors ligne", "Sans véhicule", "Invitations"], value: $filter)
        if shown.isEmpty { FleetNote(text: "Aucun chauffeur correspondant.") }
        ForEach(Array(shown.enumerated()), id: \.offset) { _, d in
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(d.s("name", "Chauffeur")).font(.system(size: 16, weight: .semibold)).foregroundColor(Theme.text)
                            Text(car(d).map { "\($0.s("model")) · \($0.s("plate"))" } ?? "Aucun véhicule attribué").font(.system(size: 13)).foregroundColor(Theme.muted)
                        }
                        Spacer()
                        FleetPill(text: !d.b("accepted") ? "Invitation" : d.b("online") ? "En ligne" : "Hors ligne",
                                  color: !d.b("accepted") ? .orange : d.b("online") ? Theme.ok : Theme.muted)
                    }
                    if !d.b("accepted") {
                        Button("Renvoyer l’invitation") { act("remind", ["driver": d.s("id")]) {} }.buttonStyle(GoldButtonStyle(filled: false)).disabled(busy)
                    }
                    if d.b("accepted") { Button("Documents du chauffeur") { docsOf = DriverPick(id: d.s("id"), driver: d) }.buttonStyle(GoldButtonStyle(filled: false)) }
                    Button(d.b("accepted") ? "Retirer de la flotte" : "Annuler l’invitation") { confirm = d }
                        .buttonStyle(GoldButtonStyle(filled: false, danger: true)).disabled(busy)
                }
            }
        }
        Color.clear.frame(height: 0).alert(
            "Retirer \(confirm?.s("name", "ce chauffeur") ?? "") ?",
            isPresented: Binding(get: { confirm != nil }, set: { if !$0 { confirm = nil } })
        ) {
            Button("Retirer", role: .destructive) { if let d = confirm { act("remove", ["driver": d.s("id")]) {} }; confirm = nil }
            Button("Annuler", role: .cancel) { confirm = nil }
        } message: { Text("Son véhicule sera libéré et il ne fera plus partie de la flotte.") }
        Color.clear.frame(height: 0).sheet(item: $docsOf) { pick in FleetDriverDocs(driver: pick.driver) }
    }
}

// MARK: - Véhicules

private struct FleetVehiclesPage: View {
    let fleet: JSON
    let busy: Bool
    @Binding var filter: String
    let act: FleetAct
    @State private var query = ""
    @State private var adding = false
    @State private var editing = ""
    @State private var confirm: JSON?

    private func listed(_ v: JSON) -> Bool {
        switch filter {
        case "Disponibles": return !v.b("taken") && usable(v)
        case "Attribués": return v.b("taken")
        case "En vérification": return !usable(v)
        default: return true
        }
    }
    private func state(_ v: JSON, _ drivers: [JSON]) -> String {
        if v.b("taken") { return drivers.first { $0.s("id") == v.s("driver") }?.s("name") ?? "Attribué" }
        if usable(v) { return "Disponible" }
        return v.s("status") == "refused" ? "Refusé" : "En vérification"
    }

    var body: some View {
        let drivers = fleet.a("drivers"), all = fleet.a("vehicles")
        let shown = all.filter { contains($0.s("model") + " " + $0.s("plate"), query) && listed($0) }
        FleetKpis {
            FleetKpi(label: "Véhicules", value: "\(all.count)", hint: "Dans votre parc") { filter = "Tous" }
            FleetKpi(label: "Disponibles", value: "\(all.filter { !$0.b("taken") && usable($0) }.count)", hint: "Libres pour un chauffeur") { filter = "Disponibles" }
            FleetKpi(label: "Attribués", value: "\(all.filter { $0.b("taken") }.count)", hint: "En service") { filter = "Attribués" }
        }
        if adding {
            Card { FleetVehicleForm(vehicle: nil, busy: busy, cancel: { adding = false }) { act("vehicle", $0) { adding = false } } }
        } else {
            Button("Ajouter un véhicule") { adding = true }.buttonStyle(GoldButtonStyle())
        }
        Field(title: "Plaque ou modèle", text: $query)
        FleetChoice(title: "", options: ["Tous", "Disponibles", "Attribués", "En vérification"], value: $filter)
        if shown.isEmpty { FleetNote(text: "Aucun véhicule correspondant.") }
        ForEach(shown, id: \.fleetId) { v in
            let specs = v.o("specs")
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    VehiclePhotos(vehicle: v)
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(v.s("model").isEmpty ? v.s("plate") : v.s("model")).font(.system(size: 16, weight: .semibold)).foregroundColor(Theme.text)
                            Text(v.s("plate")).font(.system(size: 13)).foregroundColor(Theme.muted)
                        }
                        Spacer()
                        FleetPill(text: state(v, drivers),
                                  color: v.b("taken") ? Theme.accent : usable(v) ? Theme.ok : Theme.warning)
                    }
                    if v.s("status") == "refused" {
                        Text("Motif : \(v.s("reason")). Corrigez la plaque pour la renvoyer.").font(.system(size: 13)).foregroundColor(Theme.warning)
                    }
                    if !vehicleFacts(specs).isEmpty { FleetNote(text: vehicleFacts(specs)) }
                    if editing == v.s("id") {
                        FleetVehicleForm(vehicle: v, busy: busy, cancel: { editing = "" }) { data in
                            var body = data; body["id"] = v.s("id")
                            act("vehicle_update", body) { editing = "" }
                        }
                    } else {
                        if v.b("taken") {
                            Button("Libérer le véhicule") { act("release", ["id": v.s("id"), "driver": v.s("driver")]) {} }.buttonStyle(GoldButtonStyle(filled: false)).disabled(busy)
                        } else {
                            Button("Changer la plaque") { editing = v.s("id") }.buttonStyle(GoldButtonStyle(filled: false)).disabled(busy)
                            Button("Supprimer") { confirm = v }.buttonStyle(GoldButtonStyle(filled: false, danger: true)).disabled(busy)
                        }
                    }
                }
            }
        }
        Color.clear.frame(height: 0).alert(
            "Supprimer ce véhicule ?",
            isPresented: Binding(get: { confirm != nil }, set: { if !$0 { confirm = nil } })
        ) {
            Button("Supprimer", role: .destructive) { if let v = confirm { act("vehicle_delete", ["id": v.s("id")]) {} }; confirm = nil }
            Button("Annuler", role: .cancel) { confirm = nil }
        } message: { Text("Immatriculation \(confirm?.s("plate") ?? ""). Les relevés passés sont conservés.") }
    }
}

private extension Dictionary where Key == String, Value == Any {
    var fleetId: String { self["id"] as? String ?? "" }
}

/// Le gérant ne donne que la plaque : StrasDrive remplit la fiche et les photos à la validation.
private struct FleetVehicleForm: View {
    let vehicle: JSON?
    let busy: Bool
    let cancel: () -> Void
    let save: (JSON) -> Void
    @State private var plate = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            FleetHeading(text: vehicle == nil ? "Ajouter un véhicule" : "Changer la plaque")
            Field(title: "Immatriculation (AB-123-CD)", text: $plate)
            FleetNote(text: "StrasDrive vérifie le véhicule, puis ajoute sa fiche et ses photos.")
            Button("Envoyer en vérification") { save(["plate": plate.uppercased().trimmingCharacters(in: .whitespaces)]) }
                .buttonStyle(GoldButtonStyle()).disabled(busy || plate.trimmingCharacters(in: .whitespaces).count < 2)
            Button("Annuler", action: cancel).buttonStyle(GoldButtonStyle(filled: false))
        }
        .onAppear { if plate.isEmpty { plate = vehicle?.s("plate") ?? "" } }
    }
}

/// Caractéristiques lisibles d'un véhicule validé.
func vehicleFacts(_ s: JSON) -> String {
    var out: [String] = []
    if !s.s("energy").isEmpty { out.append(s.s("energy")) }
    if !s.s("color").isEmpty { out.append(s.s("color")) }
    if s.i("seats") > 0 { out.append("\(s.i("seats")) places") }
    if !s.s("firstRegistration").isEmpty { out.append("depuis le \(frenchDay(s.s("firstRegistration")))") }
    if s.i("doors") > 0 { out.append("\(s.i("doors")) portes") }
    if s.i("power") > 0 { out.append("\(s.i("power")) kW") }
    return out.joined(separator: " · ")
}

// MARK: - Revenus et Performances

private struct FleetReportPage: View {
    let stats: Bool
    let fleetName: String
    @Binding var desk: JSON?
    @State private var from = Date()
    @State private var to = Date()
    @State private var rows: [JSON]?
    @State private var error = ""
    @State private var query = ""
    @State private var group = "Tous"
    @State private var limit = ""
    @State private var saving = false
    @State private var loadedLimit = false

    private struct Line: Identifiable { let id: String; let label: String; var trips = 0; var net = 0.0; var hours = 0.0 }

    private func lines(_ r: [JSON]) -> [Line] {
        let byCar = stats && group == "Véhicules"
        var out: [Line] = []
        for row in r {
            let label = byCar ? row.s("vehicle", "Véhicule") : row.s("driver", "Chauffeur"), key = byCar ? label : row.s("driver_id")
            if !out.contains(where: { $0.id == key }) { out.append(Line(id: key, label: label)) }
            guard let i = out.firstIndex(where: { $0.id == key }) else { continue }
            out[i].trips += row.i("trips"); out[i].net += row.d("net"); out[i].hours += row.d("hours")
        }
        return out.filter { contains($0.label, query) }
    }

    var body: some View {
        FleetPeriod(from: $from, to: $to)
            .task(id: dayText(from) + dayText(to)) {
                rows = nil; error = ""
                do { rows = try await FleetAPI.report(from: dayText(from), to: dayText(to)) }
                catch { if !Task.isCancelled { self.error = error.localizedDescription } }
            }
        ErrorText(message: error)
        if stats, let d = desk { cashLimit(d) }
        if let r = rows {
            if !stats { money(r) }
            Field(title: "Rechercher", text: $query)
            if stats { FleetChoice(title: "", options: ["Tous", "Chauffeurs", "Véhicules"], value: $group) }
            let list = lines(r)
            if list.isEmpty { FleetNote(text: "Aucune course terminée sur cette période.") }
            ForEach(list) { g in
                Card {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(g.label).font(.system(size: 16, weight: .semibold)).foregroundColor(Theme.text)
                            Text("\(g.trips) courses" + (stats ? " · \(hoursText(g.hours)) h en ligne" : "")).font(.system(size: 13)).foregroundColor(Theme.muted)
                        }
                        Spacer()
                        Text(euro(g.net)).font(.system(size: 16, weight: .bold)).foregroundColor(Theme.accent)
                    }
                }
            }
        } else if error.isEmpty { FleetLoading() }
    }

    @ViewBuilder private func money(_ r: [JSON]) -> some View {
        let gross = r.reduce(0.0) { $0 + $1.d("gross") }, net = r.reduce(0.0) { $0 + $1.d("net") }
        FleetKpis {
            FleetKpi(label: "Montant TTC", value: euro(gross), hint: "\(r.reduce(0) { $0 + $1.i("trips") }) courses terminées")
            FleetKpi(label: "dont TVA 10 %", value: euro(gross / 11), hint: "HT : \(euro(gross - gross / 11))")
            FleetKpi(label: "Commission et frais", value: euro(gross - net), hint: "StrasDrive et paiement")
            FleetKpi(label: "Revenus chauffeurs", value: euro(net), hint: "Après commission")
        }
        Button("Exporter le relevé (CSV, Excel)") { export(r) }.buttonStyle(GoldButtonStyle(filled: false)).disabled(r.isEmpty)
    }

    private func cashLimit(_ d: JSON) -> some View {
        Card {
            VStack(alignment: .leading, spacing: 10) {
                FleetHeading(text: "Limite par course en espèces · \(d.has("cashLimit") ? euro(d.d("cashLimit")) : "Désactivée")")
                Field(title: "Maximum en euros · 0 pour bloquer, vide pour désactiver", text: $limit, keyboard: .decimalPad)
                Button("Enregistrer la limite") {
                    saving = true; error = ""
                    Task {
                        do { desk = try await FleetAPI.desk("cash", ["limit": limit.replacingOccurrences(of: ",", with: ".").trimmingCharacters(in: .whitespaces)]) }
                        catch { self.error = error.localizedDescription }
                        saving = false
                    }
                }.buttonStyle(GoldButtonStyle(filled: false)).disabled(saving)
            }
        }
        .onAppear { if !loadedLimit { loadedLimit = true; limit = d.has("cashLimit") ? d.s("cashLimit") : "" } }
    }

    /// Même fichier que sur le site : séparateur « ; », virgule décimale.
    private func export(_ r: [JSON]) {
        func n(_ v: Double) -> String { String(format: "%.2f", v).replacingOccurrences(of: ".", with: ",") }
        func cell(_ v: String) -> String { v.contains(where: { ";\"\n".contains($0) }) ? "\"" + v.replacingOccurrences(of: "\"", with: "\"\"") + "\"" : v }
        var lines = [["Chauffeur", "Véhicule", "Courses", "Heures en ligne", "Montant TTC (€)", "dont TVA 10 % (€)", "Montant HT (€)", "Commission et frais (€)", "Revenus chauffeur (€)"]]
        for x in r {
            let g = x.d("gross"), net = x.d("net")
            lines.append([x.s("driver"), x.s("vehicle"), "\(x.i("trips"))", hoursText(x.d("hours")), n(g), n(g / 11), n(g - g / 11), n(g - net), n(net)])
        }
        let text = "\u{FEFF}" + lines.map { $0.map(cell).joined(separator: ";") }.joined(separator: "\r\n")
        let safe = fleetName.components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty }.joined(separator: "-")
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("releve-\(safe)-\(dayText(from))-au-\(dayText(to)).csv")
        do { try text.write(to: url, atomically: true, encoding: .utf8); presentShare([url]) } catch { self.error = "Export impossible, réessayez." }
    }
}

// MARK: - Messagerie

private struct FleetNewsPage: View {
    @Binding var desk: JSON?
    @State private var filter = "Tous"
    @State private var error = ""
    var body: some View {
        FleetChoice(title: "", options: ["Tous", "Non lus"], value: $filter)
        ErrorText(message: error)
        if let d = desk {
            let news = d.a("news").filter { filter == "Tous" || $0.s("read_at").isEmpty }
            if news.isEmpty { FleetNote(text: "Aucun message à afficher.") }
            ForEach(Array(news.enumerated()), id: \.offset) { _, n in
                Card {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(n.s("message")).font(.system(size: 15.5, weight: n.s("read_at").isEmpty ? .semibold : .regular)).foregroundColor(Theme.text)
                        FleetNote(text: shortDate(n.s("created_at")))
                        if n.s("read_at").isEmpty {
                            Button("Marquer comme lu") {
                                Task { do { desk = try await FleetAPI.desk("read", ["id": n.s("id")]) } catch { self.error = error.localizedDescription } }
                            }.buttonStyle(GoldButtonStyle(filled: false))
                        }
                    }
                }
            }
        } else { FleetLoading() }
    }
}

// MARK: - Documents

private struct FleetDocumentsPage: View {
    @Binding var desk: JSON?
    var body: some View {
        if let d = desk {
            let files = d.a("files")
            let states = fleetDocs.map { k in fleetDocState(files.first { $0.s("kind") == k }) }
            FleetKpis {
                FleetKpi(label: "À jour", value: "\(states.filter { !fleetAlerts.contains($0) }.count)", hint: "Sur \(fleetDocs.count) pièces obligatoires")
                FleetKpi(label: "À déposer ou refusés", value: "\(states.filter { ["À déposer", "Refusé", "Expiré"].contains($0) }.count)", hint: "Bloquent l’activité")
                FleetKpi(label: "Expirent bientôt", value: "\(states.filter { $0 == "Expire bientôt" }.count)", hint: "Dans les 30 jours")
            }
            FleetNote(text: "Une alerte apparaît 30 jours avant l’échéance. Pensez à indiquer la date de fin de validité.")
            Button("Consulter les conditions générales") { AppPage.open("https://strasdrive.fr/terms") }.buttonStyle(GoldButtonStyle(filled: false))
            ForEach(fleetDocs, id: \.self) { kind in FleetDocumentCard(kind: kind, file: files.first { $0.s("kind") == kind }, desk: $desk) }
        } else { FleetLoading() }
    }
}

private struct FleetDocumentCard: View {
    let kind: String
    let file: JSON?
    @Binding var desk: JSON?
    @State private var picked: URL?
    @State private var picking = false
    @State private var hasExpiry = false
    @State private var expiry = Date()
    @State private var busy = false
    @State private var error = ""

    var body: some View {
        let state = fleetDocState(file)
        Card {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    FleetHeading(text: kind)
                    Spacer()
                    FleetPill(text: state, color: ["À déposer", "Refusé", "Expiré"].contains(state) ? Theme.danger : state == "Expire bientôt" ? Theme.warning : Theme.ok)
                }
                if let f = file {
                    FleetNote(text: [f.s("name"), f.s("review"), f.s("reason"), f.s("expiry").isEmpty ? "" : "Échéance \(frenchDay(f.s("expiry")))"].filter { !$0.isEmpty }.joined(separator: " · "))
                    Button("Télécharger") { run { try await download() } }.buttonStyle(GoldButtonStyle(filled: false)).disabled(busy)
                }
                Button(picked?.lastPathComponent ?? "Choisir un PDF · 2 Mo maximum") { picking = true }.buttonStyle(GoldButtonStyle(filled: false))
                Toggle("Indiquer une échéance", isOn: $hasExpiry).foregroundColor(Theme.text).tint(Theme.ok)
                if hasExpiry {
                    DatePicker("Échéance", selection: $expiry, displayedComponents: .date).foregroundColor(Theme.text).environment(\.locale, Locale(identifier: "fr_FR"))
                }
                ErrorText(message: error)
                Button { run { try await upload() } } label: { if busy { ProgressView() } else { Text(file == nil ? "Déposer" : "Remplacer") } }
                    .buttonStyle(GoldButtonStyle()).disabled(busy || picked == nil)
            }
        }
        .sheet(isPresented: $picking) { DocumentPicker { picked = $0 } }
        .onAppear { if let d = parisFormatter.date(from: file?.s("expiry") ?? "") { expiry = d; hasExpiry = true } }
    }

    private func run(_ work: @escaping () async throws -> Void) {
        busy = true; error = ""
        Task {
            do { try await work() } catch { self.error = error.localizedDescription }
            busy = false
        }
    }

    private func upload() async throws {
        guard let url = picked, let data = try? Data(contentsOf: url) else { throw NativeError(message: "Lecture du PDF impossible") }
        guard data.starts(with: Array("%PDF-".utf8)) else { throw NativeError(message: "Choisissez un fichier PDF.") }
        guard data.count <= 2 * 1024 * 1024 else { throw NativeError(message: "Choisissez un PDF de 2 Mo maximum.") }
        desk = try await FleetAPI.desk("upload", ["kind": kind, "name": url.lastPathComponent, "file": data.base64EncodedString(), "expiry": hasExpiry ? dayText(expiry) : ""])
        picked = nil
    }

    private func download() async throws {
        let d = try await FleetAPI.desk("download", ["kind": kind])
        guard let data = Data(base64Encoded: d.s("file"), options: .ignoreUnknownCharacters), !data.isEmpty else { throw NativeError(message: "Document indisponible") }
        let name = (d.s("name", "document.pdf") as NSString).lastPathComponent
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        try data.write(to: url)
        presentShare([url])
    }
}

// MARK: - Côté chauffeur : invitation et choix du véhicule

/// Fichier choisi (PDF ou photo) déposé dans l'espace privé du chauffeur ; renvoie son emplacement.
private func sendPrivateFile(_ url: URL, name: String, user: String) async throws -> String {
    guard !user.isEmpty else { throw NativeError(message: "Session indisponible, reconnectez-vous.") }
    guard let data = try? Data(contentsOf: url), data.count <= 10 * 1024 * 1024 else { throw NativeError(message: "Fichier illisible ou trop lourd (10 Mo maximum).") }
    let ext = url.pathExtension.lowercased()
    let kinds = ["pdf": "application/pdf", "png": "image/png", "webp": "image/webp", "heic": "image/heic", "jpg": "image/jpeg", "jpeg": "image/jpeg"]
    guard let mime = kinds[ext] else { throw NativeError(message: "Choisissez un PDF ou une photo.") }
    let path = "\(user)/flotte-\(name)-\(Int(Date().timeIntervalSince1970 * 1000)).\(ext)"
    try await StorageUpload.put(bucket: "driver-documents", path: path, data: data, mime: mime)
    return path
}

private func fleetDocLabel(_ status: String) -> (String, Color) {
    switch status {
    case "approved": return ("Validé", Theme.ok)
    case "refused": return ("Refusé", Theme.danger)
    case "pending": return ("En attente", Theme.warning)
    default: return ("À envoyer", Theme.muted)
    }
}

private struct DocPick: Identifiable { let id: String }

/// Invitation, puis tout sur une page : gérant, véhicule, documents, changement, départ.
struct FleetMemberView: View {
    @EnvironmentObject var session: Session
    @State private var fleet: JSON?
    @State private var member: JSON = [:]
    @State private var mine: JSON = [:]
    @State private var error = ""
    @State private var busy = false
    @State private var picking: DocPick?
    @State private var opened: IdentifiedJSON?
    @State private var sending = ""
    @State private var leaving = false
    @State private var papers = false

    private var role: String { fleet?.s("role") ?? "" }
    private static let names = ["driving_license": "Permis de conduire", "vtc_card": "Carte VTC"]
    private static func initials(_ name: String) -> String { name.split(separator: " ").prefix(2).compactMap { $0.first.map(String.init) }.joined().uppercased() }
    private static func photo(_ v: JSON) -> String { v.s("status") == "approved" ? ((v["photos"] as? [String])?.first ?? "") : "" }

    var body: some View {
        Screen(role == "invited" ? "Invitation" : "Flotte") {
            ErrorText(message: error)
            if let f = fleet {
                switch role {
                case "invited": invitation(f)
                case "driver": page(f)
                default: FleetNote(text: "Vous ne faites partie d’aucune flotte. Un gérant peut vous inviter avec votre adresse e-mail chauffeur.")
                }
            } else if error.isEmpty { FleetLoading() }
        }
        .background(NavigationLink(destination: DocumentsView(), isActive: $papers) { EmptyView() })
        .alert("Quitter la flotte ?", isPresented: $leaving) {
            Button("Quitter", role: .destructive) { act("leave") }
            Button("Rester", role: .cancel) {}
        } message: { Text("Votre véhicule sera libéré et vos documents remis au gérant seront supprimés.") }
        .sheet(item: $opened) { document($0.json) }
        .task {
            while !Task.isCancelled {
                do {
                    let latest = try await FleetAPI.fleet("view")
                    if !busy { fleet = latest }
                    if latest.s("role") == "driver" {
                        if let details = try? await FleetAPI.fleet("member"), sending.isEmpty { member = details }
                        if let docs = try? await NativeAPI.shared.call("GET", "/drivers/me/documents") { mine = docs.o("page") }
                    }
                } catch { if !Task.isCancelled && fleet == nil { self.error = error.localizedDescription } }
                try? await Task.sleep(nanoseconds: 15_000_000_000)
            }
        }
    }

    @ViewBuilder private func invitation(_ f: JSON) -> some View {
        let name = f.s("name", "Une flotte")
        VStack(spacing: 16) {
            Text(Self.initials(name)).font(.system(size: 27, weight: .bold)).foregroundColor(.white).frame(width: 84, height: 84).background(Circle().fill(Color(sd: 0x2B3F4E)))
            Text("\(name)\nvous invite").font(.system(size: 24, weight: .bold)).foregroundColor(.white).multilineTextAlignment(.center)
        }.frame(maxWidth: .infinity).padding(.vertical, 22)
        RPBox {
            promise("car", "Vous roulez avec ses véhicules"); RPLine()
            promise("mappin.and.ellipse", "Le gérant voit votre position", "Quand vous êtes en ligne"); RPLine()
            promise("point.topleft.down.curvedto.point.bottomright.up", "Il voit aussi vos courses"); RPLine()
            promise("rectangle.portrait.and.arrow.right", "Vous partez quand vous voulez")
        }
        RPButton(title: "Rejoindre la flotte", busy: busy) { act("accept") }
        RPButton(title: "Refuser", white: false) { act("decline") }.disabled(busy)
    }
    private func promise(_ icon: String, _ title: String, _ text: String = "") -> some View {
        HStack(spacing: 12) { Image(systemName: icon).font(.system(size: 17)).foregroundColor(.white).frame(width: 24); RPText(title: title, detail: text) }.frame(minHeight: 54)
    }

    @ViewBuilder private func page(_ f: JSON) -> some View {
        let manager = member.o("manager"), all = f.a("vehicles"), me = f.s("me")
        let car = all.first { $0.s("driver") == me }, others = all.filter { $0.s("driver") != me }
        RPBox {
            HStack(spacing: 12) {
                Text(Self.initials(manager.s("name", f.s("name")))).font(.system(size: 16, weight: .bold)).foregroundColor(.white).frame(width: 44, height: 44).background(Circle().fill(Color(sd: 0x2B3F4E)))
                RPText(title: f.s("name"), detail: manager.s("name").isEmpty ? "" : "Gérant : \(manager.s("name"))")
                if !manager.s("phone").isEmpty { RPRound(icon: "phone", label: "Appeler le gérant") { open("tel://\(manager.s("phone").filter { $0.isNumber || $0 == "+" })") } }
                if !manager.s("email").isEmpty { RPRound(icon: "envelope", label: "Écrire au gérant") { open("mailto:\(manager.s("email"))") } }
            }.frame(minHeight: 70)
        }
        if let v = car {
            VStack(spacing: 0) {
                CarStage { CarPicture(photo: Self.photo(v), color: v.o("specs").s("color")) }
                HStack {
                    RPText(title: v.s("model").isEmpty ? plateText(v.s("plate")) : v.s("model"), detail: plateText(v.s("plate")))
                    RPSmall(title: "Libérer") { act("release", ["id": v.s("id"), "driver": me]) }.disabled(busy)
                }.padding(16)
            }.background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 20)).overlay(RoundedRectangle(cornerRadius: 20).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
        } else { FleetNote(text: others.isEmpty ? "Le gérant n’a pas encore ajouté de véhicule." : "Prenez un véhicule en bas de la page.") }
        let list = member.a("documents")
        if !list.isEmpty {
            RPTitle(text: "Documents")
            RPBox {
                ForEach(Array(list.enumerated()), id: \.offset) { _, d in
                    let status = d.s("status"), look = Self.look(status)
                    DPLink(icon: d.s("type") == "other" && status == "missing" ? "plus" : docIcons[d.s("type")] ?? "doc.text", title: Self.names[d.s("type")] ?? d.s("label"), value: sending == d.s("type") ? "Envoi…" : look.0, tint: status == "refused" ? Theme.danger : Theme.muted, dot: look.1) { error = ""; opened = IdentifiedJSON(json: d) }
                    RPLine()
                }
                DPLink(icon: "folder", title: "Documents StrasDrive", value: mine.s("summary"), dot: papersTone) { papers = true }
            }
        }
        if !others.isEmpty {
            RPTitle(text: car == nil ? "Prendre un véhicule" : "Changer de véhicule")
            RPBox {
                ForEach(Array(others.enumerated()), id: \.offset) { index, v in
                    let free = !v.b("taken") && usable(v)
                    if index > 0 { RPLine() }
                    HStack(spacing: 13) {
                        CarPicture(photo: Self.photo(v), color: v.o("specs").s("color"), small: true)
                        RPText(title: v.s("model").isEmpty ? plateText(v.s("plate")) : v.s("model"), detail: plateText(v.s("plate")))
                        if free { RPSmall(title: "Prendre", white: true) { act(car == nil ? "claim" : "switch", ["id": v.s("id")]) }.disabled(busy) }
                        else { Text(v.b("taken") ? "Occupé" : "En vérification").font(.system(size: 13.5)).foregroundColor(Theme.muted) }
                    }.frame(minHeight: 70)
                }
            }
        }
        Button("Quitter la flotte") { leaving = true }.font(.system(size: 15.5, weight: .bold)).foregroundColor(Theme.danger).frame(maxWidth: .infinity, minHeight: 46).disabled(busy)
    }

    private static func look(_ status: String) -> (String, String?) {
        switch status {
        case "approved": return ("Validé", "ok")
        case "pending": return ("En vérification", "wait")
        case "refused": return ("Refusé", "bad")
        default: return ("Ajouter", nil)
        }
    }
    private var papersTone: String? {
        guard !mine.isEmpty else { return nil }
        let todo = mine.a("todo")
        if todo.contains(where: { $0.s("tone") == "bad" }) { return "bad" }
        return !todo.isEmpty ? "warn" : mine.s("summary") == "À jour" ? "ok" : "wait"
    }

    private func document(_ d: JSON) -> some View {
        ZStack {
            Theme.card.ignoresSafeArea()
            VStack(alignment: .leading, spacing: 14) {
                HStack { Text(Self.names[d.s("type")] ?? d.s("label")).font(.system(size: 21, weight: .bold)).foregroundColor(.white); Spacer(); CloseX { opened = nil } }
                if !d.s("reason").isEmpty { Text("Refusé : \(d.s("reason"))").font(.system(size: 15)).foregroundColor(Theme.danger) }
                if !d.s("url").isEmpty { RPButton(title: "Voir le document", white: false) { open(d.s("url")) } }
                RPButton(title: d.s("status") == "missing" ? "Choisir une photo ou un PDF" : "Remplacer", busy: !sending.isEmpty) { picking = DocPick(id: d.s("type")) }
                ErrorText(message: error)
                DPNote(text: "Seul votre gérant voit ce document.")
                Spacer()
            }.padding(18)
        }
        .preferredColorScheme(.dark)
        .sheet(item: $picking) { doc in DocumentPicker { url in picking = nil; upload(doc.id, url) } }
    }

    private func open(_ link: String) { AppPage.open(link) }

    private func upload(_ type: String, _ url: URL) {
        sending = type; error = ""
        Task {
            var path = ""
            do {
                path = try await sendPrivateFile(url, name: type, user: session.user.s("id"))
                member = try await FleetAPI.fleet("doc_send", ["type": type, "path": path])
                opened = nil; await MenuBadge.shared.refresh()
            } catch {
                self.error = error.localizedDescription
                if !path.isEmpty { await StorageUpload.remove(bucket: "driver-documents", path: path) }
            }
            sending = ""
        }
    }

    private func act(_ action: String, _ payload: JSON = [:]) {
        guard !busy else { return }
        busy = true; error = ""
        Task {
            do {
                fleet = try await FleetAPI.fleet(action, payload)
                if action == "accept", let details = try? await FleetAPI.fleet("member") { member = details }
                await MenuBadge.shared.refresh()
            } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

/// Côté gérant : documents remis par un chauffeur, à valider ou refuser.
private struct FleetDriverDocs: View {
    let driver: JSON
    @Environment(\.presentationMode) private var presentation
    @State private var documents: [JSON] = []
    @State private var loading = true
    @State private var busy = false
    @State private var error = ""
    @State private var refusing = ""
    @State private var reason = ""

    var body: some View {
        NavigationView {
            Screen(driver.s("name", "Chauffeur"), onClose: { presentation.wrappedValue.dismiss() }) {
                ErrorText(message: error)
                if loading { FleetLoading() }
                ForEach(Array(documents.enumerated()), id: \.offset) { _, d in
                    let type = d.s("type"), status = d.s("status"), state = fleetDocLabel(status)
                    Card {
                        VStack(alignment: .leading, spacing: 10) {
                            HStack {
                                Text(d.s("label")).font(.system(size: 16, weight: .semibold)).foregroundColor(.white)
                                Spacer()
                                FleetPill(text: status == "missing" ? "Non reçu" : state.0, color: state.1)
                            }
                            if !d.s("reason").isEmpty { Text(d.s("reason")).font(.system(size: 14)).foregroundColor(Theme.danger) }
                            if !d.s("url").isEmpty { Button("Ouvrir le document") { AppPage.open(d.s("url")) }.buttonStyle(GoldButtonStyle(filled: false)) }
                            if refusing == type {
                                Field(title: "Motif du refus", text: $reason)
                                Button("Confirmer le refus") { review(type, false) }.buttonStyle(GoldButtonStyle(filled: false, danger: true)).disabled(busy || reason.trimmingCharacters(in: .whitespaces).count < 3)
                            } else if status != "missing" {
                                HStack(spacing: 10) {
                                    if status != "refused" { Button("Refuser") { refusing = type; reason = "" }.buttonStyle(GoldButtonStyle(filled: false, danger: true)).disabled(busy) }
                                    if status != "approved" { Button("Valider") { review(type, true) }.buttonStyle(GoldButtonStyle()).disabled(busy) }
                                }
                            }
                        }
                    }
                }
            }
        }
        .accentColor(Theme.accent)
        .task {
            do { documents = try await FleetAPI.fleet("docs", ["driver": driver.s("id")]).a("documents") } catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func review(_ type: String, _ approve: Bool) {
        busy = true; error = ""
        Task {
            do {
                documents = try await FleetAPI.fleet("doc_review", ["driver": driver.s("id"), "type": type, "approve": approve, "reason": reason]).a("documents")
                refusing = ""; reason = ""
            } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

private struct DriverPick: Identifiable { let id: String; let driver: JSON }
