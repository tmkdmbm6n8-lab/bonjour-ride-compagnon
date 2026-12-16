import SwiftUI

// MARK: - Espace flotte (gérant d'une société VTC) — mêmes fonctions SQL que le bureau flotte du site

enum FleetAPI {
    /// Actions de gestion (sd_fleet).
    static func fleet(_ action: String, _ payload: JSON = [:]) async throws -> JSON {
        try await NativeAPI.shared.call("POST", "/fleet", body: ["action": action, "payload": payload]).o("result")
    }
    /// Bureau (sd_fleet_desk) : documents, messages.
    static func desk(_ action: String, _ payload: JSON = [:]) async throws -> JSON {
        try await NativeAPI.shared.call("POST", "/fleet", body: ["desk": true, "action": action, "payload": payload]).o("result")
    }
    /// Relevé par chauffeur sur une période.
    static func report(from: String, to: String) async throws -> [JSON] {
        try await NativeAPI.shared.call("POST", "/fleet", body: ["desk": true, "action": "report", "payload": ["from": from, "to": to]]).a("result")
    }
}

private let fleetDocs = ["Assurance professionnelle", "Registre VTC", "Justificatif d’entreprise"]

private func parisDay(_ plus: Int = 0) -> String {
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: "Europe/Paris")!
    let date = cal.date(byAdding: .day, value: plus, to: Date())!
    let f = DateFormatter(); f.calendar = cal; f.timeZone = cal.timeZone; f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd"
    return f.string(from: date)
}

private func parisMonthStart() -> String { String(parisDay().prefix(8)) + "01" }

private func fleetDocState(_ d: JSON?) -> String {
    guard let d, !d.isEmpty else { return "À déposer" }
    let expiry = d.s("expiry")
    if d.s("review") == "Refusé" { return "Refusé" }
    if !expiry.isEmpty && expiry < parisDay() { return "Expiré" }
    if !expiry.isEmpty && expiry <= parisDay(30) { return "Expire bientôt" }
    return d.s("review", "En attente")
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

struct FleetSpaceView: View {
    @EnvironmentObject var session: Session
    @State private var tab = 0
    @State private var fleet: JSON?
    @State private var desk: JSON?
    @State private var error = ""
    @State private var busy = false
    @State private var revision = 0
    private let titles = ["Accueil", "Chauffeurs", "Véhicules", "Revenus", "Compte"]

    var body: some View {
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(fleet?.s("name").isEmpty == false ? fleet!.s("name") : session.user.s("fleetName", "Ma flotte"))
                        .font(.system(size: 13, weight: .semibold)).foregroundColor(Theme.gold)
                    Text(titles[tab]).font(.system(size: 26, weight: .bold)).foregroundColor(.white)
                }
                Picker("", selection: $tab) {
                    Text("Accueil").tag(0); Text("Équipe").tag(1); Text("Autos").tag(2); Text("Revenus").tag(3); Text("Compte").tag(4)
                }.pickerStyle(.segmented)
            }
            .padding(.horizontal, 16).padding(.top, 18).padding(.bottom, 10)
            ScrollView {
                VStack(spacing: 14) {
                    ErrorText(message: error)
                    if let f = fleet {
                        switch tab {
                        case 0: home(f)
                        case 1: FleetDriversView(fleet: f, busy: busy, act: act)
                        case 2: FleetVehiclesView(fleet: f, busy: busy, act: act)
                        case 3: FleetRevenueView()
                        default: account(f)
                        }
                    } else {
                        ProgressView().progressViewStyle(CircularProgressViewStyle(tint: Theme.gold)).padding(40)
                    }
                }
                .padding(.horizontal, 16).padding(.bottom, 32)
            }
        }
        .background(Theme.bg.ignoresSafeArea())
        .task(id: revision) {
            while !Task.isCancelled {
                do { fleet = try await FleetAPI.fleet("view"); desk = try await FleetAPI.desk("view"); error = "" }
                catch { self.error = error.localizedDescription }
                try? await Task.sleep(nanoseconds: 15_000_000_000)
            }
        }
    }

    private func act(_ action: String, _ payload: JSON, _ done: @escaping () -> Void) {
        guard !busy else { return }
        busy = true; error = ""
        Task {
            do { fleet = try await FleetAPI.fleet(action, payload); done() }
            catch { self.error = error.localizedDescription }
            busy = false
        }
    }

    @ViewBuilder private func metric(_ value: Int, _ label: String, _ target: Int) -> some View {
        Button { tab = target } label: {
            VStack(alignment: .leading, spacing: 4) {
                Text("\(value)").font(.system(size: 22, weight: .bold)).foregroundColor(Theme.gold)
                Text(label).font(.system(size: 12.5)).foregroundColor(Theme.muted)
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(12)
            .background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(Theme.line, lineWidth: 1))
        }.buttonStyle(.plain)
    }

    @ViewBuilder private func home(_ f: JSON) -> some View {
        let drivers = f.a("drivers"), vehicles = f.a("vehicles"), today = f.o("today")
        let files = desk?.a("files") ?? []
        let alerts = fleetDocs.filter { k in ["À déposer", "Refusé", "Expiré", "Expire bientôt"].contains(fleetDocState(files.first { $0.s("kind") == k })) }.count
        Card {
            VStack(alignment: .leading, spacing: 6) {
                Text("Revenus chauffeurs aujourd’hui").font(.system(size: 13)).foregroundColor(Theme.gold)
                Text(euro(today.d("net"))).font(.system(size: 32, weight: .bold)).foregroundColor(.white)
                Text("\(today.i("count")) course(s) terminée(s) · \(euro(today.d("gross"))) TTC").font(.system(size: 14)).foregroundColor(Theme.muted)
            }
        }
        HStack(spacing: 8) {
            metric(drivers.filter { $0.b("online") }.count, "En ligne", 1)
            metric(drivers.filter { $0.b("accepted") && !$0.b("online") }.count, "Hors ligne", 1)
            metric(vehicles.filter { !$0.b("taken") }.count, "Autos libres", 2)
        }
        Card {
            VStack(alignment: .leading, spacing: 8) {
                Text("À suivre").font(.system(size: 17, weight: .semibold)).foregroundColor(Theme.text)
                Row(title: "Documents à compléter ou renouveler", value: "\(alerts)")
                Row(title: "Invitations en attente", value: "\(drivers.filter { !$0.b("accepted") }.count)")
                Row(title: "Messages non lus", value: "\((desk?.a("news") ?? []).filter { $0.s("read_at").isEmpty }.count)")
            }
        }
    }

    @ViewBuilder private func account(_ f: JSON) -> some View {
        let files = desk?.a("files") ?? []
        Card {
            VStack(alignment: .leading, spacing: 10) {
                Text("Documents de la société").font(.system(size: 17, weight: .semibold)).foregroundColor(Theme.text)
                ForEach(fleetDocs, id: \.self) { k in
                    let d = files.first { $0.s("kind") == k }
                    let state = fleetDocState(d)
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(k).font(.system(size: 15)).foregroundColor(Theme.text)
                            if let e = d?.s("expiry"), !e.isEmpty { Text("Échéance \(e)").font(.system(size: 12.5)).foregroundColor(Theme.muted) }
                        }
                        Spacer()
                        FleetPill(text: state, color: ["À déposer", "Refusé", "Expiré"].contains(state) ? Theme.danger : state == "Expire bientôt" ? .orange : Theme.ok)
                    }
                }
                Button("Déposer ou remplacer (site)") { WebFallback.open("/contact?topic=fleet") }.buttonStyle(GoldButtonStyle(filled: false))
            }
        }
        let news = desk?.a("news") ?? []
        if !news.isEmpty {
            Card {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Messages").font(.system(size: 17, weight: .semibold)).foregroundColor(Theme.text)
                    ForEach(Array(news.prefix(15).enumerated()), id: \.offset) { _, n in
                        Text(n.s("message")).font(.system(size: 14.5, weight: n.s("read_at").isEmpty ? .semibold : .regular)).foregroundColor(Theme.text)
                    }
                }
            }
        }
        Card {
            VStack(alignment: .leading, spacing: 10) {
                Text(f.s("name")).font(.system(size: 17, weight: .semibold)).foregroundColor(Theme.text)
                Text("\(f.a("drivers").filter { $0.b("accepted") }.count) chauffeur(s) · \(f.a("vehicles").count) véhicule(s)").font(.system(size: 13.5)).foregroundColor(Theme.muted)
                Button("Ouvrir le bureau complet (site)") { WebFallback.open("/contact?topic=fleet") }.buttonStyle(GoldButtonStyle(filled: false))
                Button("Actualiser") { revision += 1 }.buttonStyle(GoldButtonStyle(filled: false))
                Button("Se déconnecter") { session.signOut() }.buttonStyle(GoldButtonStyle(filled: false, danger: true))
            }
        }
    }
}

private struct FleetDriversView: View {
    let fleet: JSON
    let busy: Bool
    let act: (String, JSON, @escaping () -> Void) -> Void
    @State private var email = ""
    @State private var confirm: JSON?

    var body: some View {
        let vehicles = fleet.a("vehicles"), drivers = fleet.a("drivers")
        Card {
            VStack(alignment: .leading, spacing: 10) {
                Text("Inviter un chauffeur").font(.system(size: 17, weight: .semibold)).foregroundColor(Theme.text)
                Field(title: "E-mail de son compte chauffeur StrasDrive", text: $email, keyboard: .emailAddress)
                Button("Envoyer l’invitation") { act("invite", ["email": email.trimmingCharacters(in: .whitespaces)]) { email = "" } }
                    .buttonStyle(GoldButtonStyle()).disabled(busy || !email.contains("@"))
            }
        }
        if drivers.isEmpty { Text("Aucun chauffeur dans la flotte.").foregroundColor(Theme.muted) }
        ForEach(Array(drivers.enumerated()), id: \.offset) { _, d in
            let car = vehicles.first { $0.s("driver") == d.s("id") }
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(d.s("name", "Chauffeur")).font(.system(size: 16, weight: .semibold)).foregroundColor(Theme.text)
                            Text(car.map { "\($0.s("model")) · \($0.s("plate"))" } ?? "Aucun véhicule").font(.system(size: 13)).foregroundColor(Theme.muted)
                        }
                        Spacer()
                        FleetPill(text: !d.b("accepted") ? "Invitation" : d.b("online") ? "En ligne" : "Hors ligne",
                                  color: !d.b("accepted") ? .orange : d.b("online") ? Theme.ok : Theme.muted)
                    }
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
    }
}

private struct FleetVehiclesView: View {
    let fleet: JSON
    let busy: Bool
    let act: (String, JSON, @escaping () -> Void) -> Void
    @State private var model = ""
    @State private var plate = ""

    var body: some View {
        let drivers = fleet.a("drivers"), vehicles = fleet.a("vehicles")
        Card {
            VStack(alignment: .leading, spacing: 10) {
                Text("Ajouter un véhicule").font(.system(size: 17, weight: .semibold)).foregroundColor(Theme.text)
                Field(title: "Marque et modèle", text: $model)
                Field(title: "Immatriculation (AB-123-CD)", text: $plate)
                Button("Enregistrer") { act("vehicle", ["model": model.trimmingCharacters(in: .whitespaces), "plate": plate.uppercased().trimmingCharacters(in: .whitespaces)]) { model = ""; plate = "" } }
                    .buttonStyle(GoldButtonStyle()).disabled(busy || model.trimmingCharacters(in: .whitespaces).isEmpty || plate.count < 2)
            }
        }
        if vehicles.isEmpty { Text("Aucun véhicule enregistré.").foregroundColor(Theme.muted) }
        ForEach(Array(vehicles.enumerated()), id: \.offset) { _, v in
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(v.s("model")).font(.system(size: 16, weight: .semibold)).foregroundColor(Theme.text)
                            Text(v.s("plate")).font(.system(size: 13)).foregroundColor(Theme.muted)
                        }
                        Spacer()
                        FleetPill(text: v.b("taken") ? (drivers.first { $0.s("id") == v.s("driver") }?.s("name") ?? "Attribué") : "Disponible",
                                  color: v.b("taken") ? Theme.gold : Theme.ok)
                    }
                    if v.b("taken") {
                        Button("Libérer le véhicule") { act("release", ["id": v.s("id"), "driver": v.s("driver")]) {} }
                            .buttonStyle(GoldButtonStyle(filled: false)).disabled(busy)
                    }
                }
            }
        }
    }
}

private struct FleetRevenueView: View {
    @State private var period = 0
    @State private var rows: [JSON]?
    @State private var error = ""

    var body: some View {
        Picker("", selection: $period) { Text("Aujourd’hui").tag(0); Text("7 jours").tag(1); Text("Ce mois").tag(2) }
            .pickerStyle(.segmented)
            .task(id: period) {
                rows = nil; error = ""
                let from = period == 0 ? parisDay() : period == 1 ? parisDay(-6) : parisMonthStart()
                do { rows = try await FleetAPI.report(from: from, to: parisDay()) } catch { self.error = error.localizedDescription }
            }
        ErrorText(message: error)
        if let r = rows {
            let gross = r.reduce(0.0) { $0 + $1.d("gross") }, net = r.reduce(0.0) { $0 + $1.d("net") }
            Card {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Courses terminées").font(.system(size: 17, weight: .semibold)).foregroundColor(Theme.text)
                    Row(title: "Montant TTC", value: euro(gross))
                    Row(title: "dont TVA 10 %", value: euro(gross / 11))
                    Row(title: "Commission et frais", value: euro(gross - net))
                    Row(title: "Revenus chauffeurs", value: euro(net))
                }
            }
            if r.isEmpty { Text("Aucune course terminée sur cette période.").foregroundColor(Theme.muted) }
            ForEach(Array(r.enumerated()), id: \.offset) { _, row in
                Card {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(row.s("driver", "Chauffeur")).font(.system(size: 16, weight: .semibold)).foregroundColor(Theme.text)
                            Text("\(row.i("trips")) courses · \(String(format: "%.1f", row.d("hours")).replacingOccurrences(of: ".", with: ",")) h en ligne").font(.system(size: 13)).foregroundColor(Theme.muted)
                        }
                        Spacer()
                        Text(euro(row.d("net"))).font(.system(size: 16, weight: .bold)).foregroundColor(Theme.gold)
                    }
                }
            }
            Text("L’export Excel (CSV) du relevé se fait depuis le site, rubrique Revenus.").font(.system(size: 12.5)).foregroundColor(Theme.muted)
        } else if error.isEmpty {
            ProgressView().progressViewStyle(CircularProgressViewStyle(tint: Theme.gold)).padding(30)
        }
    }
}
