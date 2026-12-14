import SwiftUI

// MARK: - Préférences de course

struct DriverPrefsView: View {
    @State private var acceptCash = true
    @State private var minRating: Double = 0
    @State private var minPay: Double = 0
    @State private var loading = true
    @State private var saving = false
    @State private var message = ""
    @State private var error = ""

    private let ratings: [Double] = [0, 4.0, 4.3, 4.5, 4.7, 4.8]
    private let pays: [Double] = [0, 1.25, 1.5, 1.75, 2.0, 2.5]

    var body: some View {
        Screen("Préférences de course") {
            if loading { ProgressView() }
            Card {
                Toggle(isOn: $acceptCash) {
                    Text("Accepter les paiements en espèces").foregroundColor(.white)
                }.toggleStyle(SwitchToggleStyle(tint: Theme.gold))
            }
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Note minimale du passager").foregroundColor(Theme.muted).font(.system(size: 13))
                    Picker("Note", selection: $minRating) {
                        ForEach(ratings, id: \.self) { Text($0 == 0 ? "Aucune" : String(format: "%.1f", $0)).tag($0) }
                    }.pickerStyle(SegmentedPickerStyle())
                }
            }
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Gain net minimum par km").foregroundColor(Theme.muted).font(.system(size: 13))
                    Picker("Gain", selection: $minPay) {
                        ForEach(pays, id: \.self) { Text($0 == 0 ? "Aucun" : String(format: "%.2f", $0)).tag($0) }
                    }.pickerStyle(SegmentedPickerStyle())
                }
            }
            ErrorText(message: error)
            Text(message).foregroundColor(Theme.ok).font(.system(size: 14))
            Button { save() } label: { if saving { ProgressView() } else { Text("Enregistrer") } }
                .buttonStyle(GoldButtonStyle()).disabled(saving || loading)
        }
        .onAppear { load() }
    }

    private func load() {
        Task {
            do {
                let res = try await NativeAPI.shared.call("GET", "/drivers/me")
                let prefs = res.o("driver").o("tripPrefs")
                acceptCash = prefs.has("acceptCash") ? prefs.b("acceptCash") : true
                minRating = prefs.d("minRiderRating")
                minPay = prefs.d("minPayPerKm")
            } catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func save() {
        saving = true; error = ""; message = ""
        Task {
            var prefs: JSON = ["acceptCash": acceptCash]
            prefs["minRiderRating"] = minRating == 0 ? (NSNull() as Any) : (minRating as Any)
            prefs["minPayPerKm"] = minPay == 0 ? (NSNull() as Any) : (minPay as Any)
            do {
                _ = try await NativeAPI.shared.call("PATCH", "/drivers/me/preferences", body: ["tripPrefs": prefs])
                message = "Préférences enregistrées."
            } catch { self.error = error.localizedDescription }
            saving = false
        }
    }
}

// MARK: - Véhicule

struct VehicleView: View {
    @State private var make = ""
    @State private var model = ""
    @State private var plate = ""
    @State private var year = ""
    @State private var color = ""
    @State private var extra: JSON = [:]
    @State private var loading = true
    @State private var saving = false
    @State private var message = ""
    @State private var error = ""

    var body: some View {
        Screen("Mon véhicule") {
            if loading { ProgressView() }
            Field(title: "Marque", text: $make)
            Field(title: "Modèle", text: $model)
            Field(title: "Plaque d’immatriculation", text: $plate)
            Field(title: "Année", text: $year, keyboard: .numberPad)
            Field(title: "Couleur", text: $color)
            ErrorText(message: error)
            Text(message).foregroundColor(Theme.ok).font(.system(size: 14))
            Button { save() } label: { if saving { ProgressView() } else { Text("Enregistrer") } }
                .buttonStyle(GoldButtonStyle()).disabled(saving || loading)
        }
        .onAppear { load() }
    }

    private func load() {
        Task {
            do {
                let res = try await NativeAPI.shared.call("GET", "/drivers/me")
                let v = res.o("driver").o("vehicle")
                make = v.s("make"); model = v.s("model"); plate = v.s("plate")
                year = v.has("year") ? String(v.i("year")) : ""; color = v.s("color")
                extra = v
            } catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func save() {
        guard let y = Int(year) else { error = "Indiquez une année valide."; return }
        saving = true; error = ""; message = ""
        Task {
            var vehicle = extra
            vehicle["make"] = make.trimmingCharacters(in: .whitespaces)
            vehicle["model"] = model.trimmingCharacters(in: .whitespaces)
            vehicle["plate"] = plate.trimmingCharacters(in: .whitespaces).uppercased()
            vehicle["year"] = y
            vehicle["color"] = color.trimmingCharacters(in: .whitespaces)
            vehicle.removeValue(forKey: "operator")
            vehicle.removeValue(forKey: "type")
            do {
                _ = try await NativeAPI.shared.call("PATCH", "/drivers/me", body: ["vehicle": vehicle])
                message = "Véhicule enregistré."
            } catch { self.error = error.localizedDescription }
            saving = false
        }
    }
}

// MARK: - Documents (consultation ; l'envoi des fichiers se fait sur le site)

struct DocumentsView: View {
    @State private var docs: [JSON] = []
    @State private var problem = ""
    @State private var loading = true
    @State private var error = ""

    private let names: [String: String] = [
        "identity": "Pièce d’identité", "driving_license": "Permis de conduire B",
        "vtc_card": "Carte professionnelle VTC", "company": "Immatriculation de l’entreprise",
        "vtc_register": "Inscription au registre VTC",
    ]

    var body: some View {
        Screen("Mes documents") {
            if loading { ProgressView() }
            ErrorText(message: error)
            if !problem.isEmpty { Card { Text(problem).foregroundColor(Theme.gold).font(.system(size: 14)) } }
            ForEach(Array(docs.enumerated()), id: \.offset) { _, d in
                Card {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(names[d.s("type")] ?? d.s("type")).foregroundColor(.white).font(.system(size: 16, weight: .semibold))
                            Spacer()
                            Text(label(d.s("status"))).font(.system(size: 13, weight: .semibold)).foregroundColor(color(d.s("status")))
                        }
                        if !d.s("validUntil").isEmpty { Text("Valable jusqu’au \(d.s("validUntil"))").foregroundColor(Theme.muted).font(.system(size: 13)) }
                        if !d.s("rejectionReason").isEmpty { Text(d.s("rejectionReason")).foregroundColor(Theme.danger).font(.system(size: 13)) }
                    }
                }
            }
            if !loading && docs.isEmpty { Text("Aucun document envoyé.").foregroundColor(Theme.muted) }
            Button { WebFallback.open("/driver/profile") } label: { Text("Envoyer ou remplacer un document") }
                .buttonStyle(GoldButtonStyle())
        }
        .onAppear {
            Task {
                do {
                    let res = try await NativeAPI.shared.call("GET", "/drivers/me/documents")
                    docs = res.a("documents")
                    problem = res.o("compliance").s("problem")
                } catch { self.error = error.localizedDescription }
                loading = false
            }
        }
    }

    private func label(_ s: String) -> String {
        switch s {
        case "approved": return "Validé"
        case "pending": return "En vérification"
        case "rejected": return "Refusé"
        case "expired": return "Expiré"
        default: return s
        }
    }

    private func color(_ s: String) -> Color {
        switch s {
        case "approved": return Theme.ok
        case "rejected", "expired": return Theme.danger
        default: return Theme.gold
        }
    }
}

// MARK: - Clients privés

struct PrivateClientsView: View {
    @State private var clients: [JSON] = []
    @State private var loading = true
    @State private var error = ""

    var body: some View {
        Screen("Clients privés") {
            if loading { ProgressView() }
            ErrorText(message: error)
            Button { WebFallback.open("/driver/private-clients") } label: { Text("Afficher mon QR code d’invitation") }
                .buttonStyle(GoldButtonStyle(filled: false))
            if !loading && clients.isEmpty { Text("Aucun client privé pour le moment.").foregroundColor(Theme.muted) }
            ForEach(Array(clients.enumerated()), id: \.offset) { _, c in
                Card {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(c.s("name")).foregroundColor(.white).font(.system(size: 17, weight: .semibold))
                        Text("\(c.i("completedTogether")) course(s) ensemble").foregroundColor(Theme.muted).font(.system(size: 13))
                        HStack(spacing: 10) {
                            Button { setBlocked(c.s("id"), !c.b("blocked")) } label: { Text(c.b("blocked") ? "Débloquer" : "Bloquer") }
                                .buttonStyle(GoldButtonStyle(filled: false))
                            Button { remove(c.s("id")) } label: { Text("Retirer") }
                                .buttonStyle(GoldButtonStyle(filled: false, danger: true))
                        }
                    }
                }
            }
        }
        .onAppear { load() }
    }

    private func load() {
        Task {
            do {
                let res = try await NativeAPI.shared.call("GET", "/drivers/me/private-clients")
                clients = res.a("clients")
            } catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func setBlocked(_ id: String, _ blocked: Bool) {
        Task {
            do { _ = try await NativeAPI.shared.call("POST", "/drivers/me/private-clients/\(id)", body: ["blocked": blocked]); load() }
            catch { self.error = error.localizedDescription }
        }
    }

    private func remove(_ id: String) {
        Task {
            do { _ = try await NativeAPI.shared.call("DELETE", "/drivers/me/private-clients/\(id)"); load() }
            catch { self.error = error.localizedDescription }
        }
    }
}

// MARK: - Carte de la demande (arrivées gares / aéroport)

struct DiscoverView: View {
    @State private var items: [JSON] = []
    @State private var loading = true
    @State private var error = ""

    var body: some View {
        Screen("Demande à venir") {
            if loading { ProgressView() }
            ErrorText(message: error)
            if !loading && items.isEmpty && error.isEmpty { Text("Rien à signaler pour le moment.").foregroundColor(Theme.muted) }
            ForEach(Array(items.enumerated()), id: \.offset) { _, it in
                Card {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(title(it)).foregroundColor(.white).font(.system(size: 16, weight: .semibold))
                        let time = it.s("estimated", it.s("scheduled"))
                        if !time.isEmpty { Text(shortDate(time)).foregroundColor(Theme.gold).font(.system(size: 14)) }
                    }
                }
            }
        }
        .onAppear {
            Task {
                do { items = try await NativeAPI.shared.call("GET", "/drivers/me/discover").a("items") }
                catch { self.error = error.localizedDescription }
                loading = false
            }
        }
    }

    private func title(_ it: JSON) -> String {
        let parts = [it.s("number"), it.s("origin"), it.s("from"), it.s("name"), it.s("kind")].filter { !$0.isEmpty }
        return parts.isEmpty ? "Arrivée" : parts.joined(separator: " · ")
    }
}

// MARK: - Données personnelles et suppression du compte

struct PrivacyView: View {
    @EnvironmentObject var session: Session
    @State private var confirm = false
    @State private var error = ""
    @State private var working = false
    @State private var legal: WebPage?

    var body: some View {
        Screen("Données personnelles") {
            Card {
                Text("Vous pouvez demander l’export de vos données depuis le site, ou supprimer définitivement votre compte ici.")
                    .foregroundColor(Theme.muted).font(.system(size: 14))
            }
            Button { WebFallback.open("/profile") } label: { Text("Exporter mes données") }
                .buttonStyle(GoldButtonStyle(filled: false))
            ErrorText(message: error)
            Button { confirm = true } label: { if working { ProgressView() } else { Text("Supprimer mon compte") } }
                .buttonStyle(GoldButtonStyle(filled: false, danger: true)).disabled(working)
        }
        .alert(isPresented: $confirm) {
            Alert(title: Text("Supprimer le compte ?"),
                  message: Text("Cette action est définitive. Votre compte et vos données personnelles seront effacés."),
                  primaryButton: .destructive(Text("Supprimer")) { delete() },
                  secondaryButton: .cancel(Text("Annuler")))
        }
    }

    private func delete() {
        working = true; error = ""
        Task {
            do {
                _ = try await NativeAPI.shared.call("POST", "/users/me/deletion-request", body: [:])
                session.signOut()
            } catch { self.error = error.localizedDescription }
            working = false
        }
    }
}

// MARK: - Facture

struct InvoiceButton: View {
    let rideId: String
    @State private var web: WebPage?
    var body: some View {
        Button { WebFallback.open("/rides/\(rideId)") } label: { Text("Voir la facture") }
            .buttonStyle(GoldButtonStyle(filled: false))
    }
}
