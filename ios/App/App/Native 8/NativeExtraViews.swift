import SwiftUI
import Network
import UserNotifications
import StoreKit
import PhotosUI

// MARK: - Réservations à l'avance (passager)

struct ScheduledListView: View {
    /// "transport" (onglet Réservation) ou "recurring" (onglet Récurrents) ; nil = les deux.
    var kind: String? = nil
    @State private var requests: [JSON] = []
    @State private var loading = true
    @State private var error = ""
    @State private var creating: String?

    var body: some View {
        Screen(kind == "recurring" ? "Réservations récurrentes" : (kind == "transport" ? "Réservation" : "Réservations à l’avance")) {
            ErrorText(message: error)
            HStack(spacing: 10) {
                if kind != "recurring" { Button { creating = "transport" } label: { Text("Vol ou train") }.buttonStyle(GoldButtonStyle()) }
                if kind != "transport" { Button { creating = "recurring" } label: { Text("Récurrente") }.buttonStyle(GoldButtonStyle(filled: kind == "recurring")) }
            }
            if loading { ProgressView() }
            if !loading && requests.filter({ kind == nil || $0.s("kind") == kind }).isEmpty { Text("Aucune réservation.").foregroundColor(Theme.muted) }
            ForEach(Array(requests.filter { kind == nil || $0.s("kind") == kind }.enumerated()), id: \.offset) { _, r in
                Card {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(r.s("kind") == "transport" ? "\(r.s("transport_type") == "flight" ? "Vol" : "Train") \(r.s("transport_number"))" : "Course récurrente")
                                .foregroundColor(Theme.text).font(.system(size: 16, weight: .bold))
                            Spacer()
                            Text(statusText(r.s("status"))).foregroundColor(r.s("status") == "canceled" ? Theme.danger : Theme.accent).font(.system(size: 13, weight: .semibold))
                        }
                        if r.has("scheduled_at") { Text(shortDate(r.s("scheduled_at"))).foregroundColor(Theme.accent).font(.system(size: 14)) }
                        if r.s("kind") == "recurring" {
                            Text("\(dayName(r.i("weekday"))) à \(r.s("local_time"))").foregroundColor(Theme.accent).font(.system(size: 14))
                        }
                        Text(r.s("pickup_address")).foregroundColor(Theme.text).font(.system(size: 14))
                        Text("→ \(r.s("dropoff_address"))").foregroundColor(Theme.text).font(.system(size: 14))
                        if ["pending", "confirmed", "modified_pending"].contains(r.s("status")) {
                            Button { cancel(r.s("id")) } label: { Text("Annuler") }
                                .buttonStyle(GoldButtonStyle(filled: false, danger: true))
                        }
                    }
                }
            }
        }
        .sheet(item: Binding(get: { creating.map { KindID(id: $0) } }, set: { creating = $0?.id })) { k in
            NewScheduledView(kind: k.id) { load() }
        }
        .onAppear { load() }
    }

    struct KindID: Identifiable { let id: String }

    private func statusText(_ s: String) -> String {
        switch s {
        case "pending": return "En attente"
        case "confirmed": return "Confirmée"
        case "modified_pending": return "Modification en attente"
        case "canceled": return "Annulée"
        default: return s
        }
    }

    private func dayName(_ d: Int) -> String {
        let names = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
        return names.indices.contains(d) ? names[d] : ""
    }

    private func load() {
        Task {
            do { requests = try await NativeAPI.shared.call("GET", "/riders/me/scheduled-requests").a("requests") }
            catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func cancel(_ id: String) {
        Task {
            do { _ = try await NativeAPI.shared.call("DELETE", "/riders/me/scheduled-requests", body: ["id": id]); load() }
            catch { self.error = error.localizedDescription }
        }
    }
}

struct NewScheduledView: View {
    let kind: String
    let onDone: () -> Void
    @Environment(\.presentationMode) private var presentation
    @State private var pickup: Place?
    @State private var dropoff: Place?
    @State private var picking: String?
    @State private var transportType = "flight"
    @State private var number = ""
    @State private var date = Date().addingTimeInterval(3600 * 24)
    @State private var weekday = 0
    @State private var payment = "wallet"
    @State private var sending = false
    @State private var error = ""

    var body: some View {
        NavigationView {
            Screen(kind == "transport" ? "Vol ou train" : "Course récurrente", onClose: { presentation.wrappedValue.dismiss() }) {
                addressRow("Départ", pickup) { picking = "pickup" }
                addressRow("Destination", dropoff) { picking = "dropoff" }
                if kind == "transport" {
                    Picker("Type", selection: $transportType) { Text("Vol").tag("flight"); Text("Train").tag("train") }
                        .pickerStyle(SegmentedPickerStyle())
                    Field(title: "Numéro de vol ou de train", text: $number)
                    DatePicker("Date et heure", selection: $date, in: Date()...).colorScheme(.dark).foregroundColor(Theme.text)
                    Picker("Paiement", selection: $payment) { Text("Portefeuille").tag("wallet"); Text("Carte").tag("card"); Text("Espèces").tag("cash") }
                        .pickerStyle(SegmentedPickerStyle())
                } else {
                    Picker("Jour", selection: $weekday) {
                        ForEach(0..<7, id: \.self) { Text(["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"][$0]).tag($0) }
                    }.pickerStyle(SegmentedPickerStyle())
                    DatePicker("Heure", selection: $date, displayedComponents: .hourAndMinute).colorScheme(.dark).foregroundColor(Theme.text)
                }
                ErrorText(message: error)
                Button { send() } label: { if sending { ProgressView() } else { Text("Réserver") } }
                    .buttonStyle(GoldButtonStyle()).disabled(sending)
            }
        }
        .accentColor(Theme.accent)
        .sheet(item: Binding(get: { picking.map { PickID(id: $0) } }, set: { picking = $0?.id })) { k in
            PlaceSearchView(title: k.id == "pickup" ? "Départ" : "Destination") { p in
                if k.id == "pickup" { pickup = p } else { dropoff = p }
            }
        }
    }

    struct PickID: Identifiable { let id: String }

    private func addressRow(_ title: String, _ place: Place?, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.system(size: 12)).foregroundColor(Theme.muted)
                Text(place?.address ?? "Choisir une adresse").foregroundColor(place == nil ? Theme.muted : .white).lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(14).background(Theme.card)
            .clipShape(RoundedRectangle(cornerRadius: 12))
        }
    }

    private func send() {
        guard let p = pickup, let d = dropoff else { error = "Choisissez les deux adresses."; return }
        var body: JSON = ["kind": kind, "pickupAddress": p.address, "dropoffAddress": d.address]
        if kind == "transport" {
            let iso = ISO8601DateFormatter()
            body["transportType"] = transportType
            body["transportNumber"] = number
            body["scheduledAt"] = iso.string(from: date)
            body["paymentMethod"] = payment
        } else {
            let cal = Calendar.current
            let comps = cal.dateComponents([.hour, .minute], from: date)
            body["weekday"] = weekday
            body["localTime"] = String(format: "%02d:%02d", comps.hour ?? 0, comps.minute ?? 0)
        }
        sending = true; error = ""
        Task {
            do {
                _ = try await NativeAPI.shared.call("POST", "/riders/me/scheduled-requests", body: body)
                onDone()
                presentation.wrappedValue.dismiss()
            } catch { self.error = error.localizedDescription }
            sending = false
        }
    }
}

// MARK: - Transports (arrivées)

struct TransportBoardView: View {
    @State private var items: [JSON] = []
    @State private var loading = true
    @State private var error = ""

    var body: some View {
        Screen("Arrivées gare et aéroport") {
            if loading { ProgressView() }
            ErrorText(message: error)
            ForEach(Array(items.enumerated()), id: \.offset) { _, it in
                Card {
                    VStack(alignment: .leading, spacing: 4) {
                        Text([it.s("number"), it.s("origin"), it.s("from")].filter { !$0.isEmpty }.joined(separator: " · "))
                            .foregroundColor(Theme.text).font(.system(size: 16, weight: .semibold))
                        let time = it.s("estimated", it.s("scheduled"))
                        if !time.isEmpty { Text(shortDate(time)).foregroundColor(Theme.accent).font(.system(size: 14)) }
                    }
                }
            }
        }
        .onAppear {
            Task {
                do { items = try await NativeAPI.shared.call("GET", "/riders/me/transport-board").a("items") }
                catch { self.error = error.localizedDescription }
                loading = false
            }
        }
    }
}

// MARK: - Chauffeur favori

struct FavoriteView: View {
    @State private var card: JSON = [:]
    @State private var loading = true
    @State private var error = ""

    var body: some View {
        Screen("Mon chauffeur favori") {
            if loading { ProgressView() }
            ErrorText(message: error)
            let driver = card.has("driver") ? card.o("driver") : card.o("favorite").o("driver")
            if !driver.s("name").isEmpty {
                Card {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(driver.s("name")).foregroundColor(Theme.text).font(.system(size: 20, weight: .bold))
                        let v = driver.o("vehicle")
                        let car = [v.s("color"), v.s("make"), v.s("model")].filter { !$0.isEmpty }.joined(separator: " ")
                        if !car.isEmpty { Text(car).foregroundColor(Theme.muted) }
                    }
                }
                Button { remove() } label: { Text("Retirer ce favori") }
                    .buttonStyle(GoldButtonStyle(filled: false, danger: true))
            } else if !loading {
                Text("Aucun chauffeur favori. Scannez le QR code d’un chauffeur pour l’ajouter.").foregroundColor(Theme.muted)
            }
            NavigationLink(destination: ScanFavoriteView()) { Text("Scanner un QR code") }
                .buttonStyle(GoldButtonStyle(filled: false))
        }
        .onAppear { load() }
    }

    private func load() {
        Task {
            do { card = try await NativeAPI.shared.call("GET", "/riders/me/favorite") }
            catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func remove() {
        Task {
            do { _ = try await NativeAPI.shared.call("DELETE", "/riders/me/favorite"); load() }
            catch { self.error = error.localizedDescription }
        }
    }
}

// MARK: - Devenir chauffeur

struct BecomeDriverView: View {
    @EnvironmentObject var session: Session
    @State private var confirmed: Set<String> = []
    @State private var status = ""
    @State private var loading = true
    @State private var sending = false
    @State private var error = ""

    var body: some View {
        Screen("Devenir chauffeur") {
            if loading { ProgressView() }
            ErrorText(message: error)
            if !status.isEmpty {
                Card {
                    Text(status == "pending" ? "Votre candidature est en cours d’examen." : "Statut de votre candidature : \(status).")
                        .foregroundColor(Theme.accent)
                }
            } else if !loading {
                Text("Confirmez que vous possédez tous les documents obligatoires :").foregroundColor(Theme.muted)
                ForEach(driverDocSpecs.filter { $0.type != "technical_inspection" }, id: \.type) { spec in
                    Toggle(isOn: Binding(get: { confirmed.contains(spec.type) },
                                         set: { on in if on { confirmed.insert(spec.type) } else { confirmed.remove(spec.type) } })) {
                        Text(spec.label).foregroundColor(Theme.text).font(.system(size: 15))
                    }.toggleStyle(SwitchToggleStyle(tint: Theme.ok))
                }
                Button { submit() } label: { if sending { ProgressView() } else { Text("Envoyer ma candidature") } }
                    .buttonStyle(GoldButtonStyle()).disabled(sending)
            }
        }
        .onAppear {
            Task {
                do {
                    let res = try await NativeAPI.shared.call("GET", "/users/me/driver-application")
                    status = res.o("application").s("status")
                } catch { self.error = error.localizedDescription }
                loading = false
            }
        }
    }

    private func submit() {
        sending = true; error = ""
        Task {
            do {
                let res = try await NativeAPI.shared.call("POST", "/users/me/driver-application", body: ["confirmedDocuments": Array(confirmed)])
                status = res.o("application").s("status", "pending")
                await session.refreshUser()
            } catch { self.error = error.localizedDescription }
            sending = false
        }
    }
}

// MARK: - Solde impayé

struct DebtsView: View {
    @State private var view: JSON = [:]
    @State private var loading = true
    @State private var error = ""
    @State private var form: PayForm?

    var body: some View {
        Screen("Solde à régulariser") {
            if loading { ProgressView() }
            ErrorText(message: error)
            let debts = view.a("debts").filter { $0.d("dueCents") > 0 }
            if debts.isEmpty && !loading { Text("Aucun montant à régulariser.").foregroundColor(Theme.muted) }
            ForEach(Array(debts.enumerated()), id: \.offset) { _, d in
                Card {
                    VStack(alignment: .leading, spacing: 6) {
                        if !d.s("label").isEmpty { Row(title: "Motif", value: d.s("label")) }
                        Row(title: "Reste à payer", value: euro(d.d("dueCents") / 100))
                        Row(title: "Date", value: shortDate(d.s("createdAt")))
                    }
                }
            }
            if !debts.isEmpty {
                Button { pay() } label: { Text("Régulariser maintenant") }.buttonStyle(GoldButtonStyle())
            }
        }
        .sheet(item: $form) { f in PaySheet(form: f) { _ in finish(f.session) } }
        .onAppear { load() }
    }

    private func load() {
        Task {
            do { view = try await NativeAPI.shared.call("GET", "/riders/me/debts") }
            catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func pay() {
        Task {
            do {
                let res = try await NativeAPI.shared.call("POST", "/riders/me/debts/checkout", body: ["inApp": true, "origin": "https://strasdrive.fr"])
                form = try PayForm(title: "Solde à régulariser", button: "Payer \(euro(res.d("amountCents") / 100))", type: "checkout", from: res)
            } catch { self.error = error.localizedDescription }
        }
    }

    private func finish(_ id: String) {
        Task {
            _ = try? await NativeAPI.shared.call("GET", "/riders/me/debts/checkout?session_id=\(id)&hosted=1")
            load()
        }
    }
}

// MARK: - Assistance

struct SupportView: View {
    @State private var items: [JSON] = []
    @State private var text = ""
    @State private var subject = ""
    @State private var error = ""
    @State private var sending = false
    @State private var loading = true

    var body: some View {
        Screen("Assistance") {
            ErrorText(message: error)
            Field(title: "Sujet", text: $subject)
            Field(title: "Votre message", text: $text)
            Button { send() } label: { if sending { ProgressView() } else { Text("Envoyer à l’assistance") } }
                .buttonStyle(GoldButtonStyle()).disabled(sending || text.trimmingCharacters(in: .whitespaces).count < 3)
            if loading { ProgressView() }
            ForEach(Array(items.enumerated()), id: \.offset) { _, t in
                Card {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(t.s("subject", "Demande")).foregroundColor(Theme.text).font(.system(size: 16, weight: .bold))
                        ForEach(Array(t.a("messages").suffix(3).enumerated()), id: \.offset) { _, m in
                            Text("\(m.s("from") == "admin" ? "Assistance" : "Vous") : \(m.s("text"))").foregroundColor(Theme.muted).font(.system(size: 13))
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
                let res = try await NativeAPI.shared.call("GET", "/users/me/support?page=0")
                items = res.a("threads").isEmpty ? res.a("requests") : res.a("threads")
            } catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func send() {
        sending = true; error = ""
        Task {
            do {
                _ = try await NativeAPI.shared.call("POST", "/users/me/support", body: ["subject": subject, "text": text])
                text = ""; subject = ""
                load()
            } catch { self.error = error.localizedDescription }
            sending = false
        }
    }
}

// MARK: - Chauffeur : assistance et sécurité (menu)

/// Bloc repliable : titre toujours visible, texte au toucher.
private struct Fold: View {
    let title: String
    let text: String
    var icon: String? = nil
    @State private var open = false
    var body: some View {
        Button { withAnimation(.easeInOut(duration: 0.2)) { open.toggle() } } label: {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 12) {
                    if let icon = icon { Image(systemName: icon).font(.system(size: 16)).foregroundColor(.white).frame(width: 24) }
                    Text(title).font(.system(size: 15.5, weight: .semibold)).foregroundColor(.white).multilineTextAlignment(.leading)
                    Spacer(minLength: 8)
                    Image(systemName: "chevron.down").font(.system(size: 13, weight: .semibold)).foregroundColor(Theme.muted).rotationEffect(.degrees(open ? 180 : 0))
                }
                if open { Text(text).font(.system(size: 14.5)).foregroundColor(Theme.muted).lineSpacing(3).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true) }
            }
            .padding(.horizontal, 16).padding(.vertical, 14).frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
        }.buttonStyle(PlainButtonStyle())
    }
}

private struct FoldGroup<Content: View>: View {
    let title: String
    let content: Content
    init(_ title: String, @ViewBuilder _ content: () -> Content) { self.title = title; self.content = content() }
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.system(size: 18, weight: .bold)).foregroundColor(.white)
            VStack(spacing: 0) { content }
                .background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 18)).overlay(RoundedRectangle(cornerRadius: 18).stroke(Theme.line, lineWidth: 1))
        }.padding(.top, 8)
    }
}

private struct ThreadPick: Identifiable { let id: String; let thread: JSON? }

/// « Assistance StrasDrive » : réponses immédiates, puis discussion avec l'équipe, sans passer par l'Inbox.
struct DriverSupportView: View {
    var onClose: (() -> Void)? = nil
    @State private var threads: [JSON] = []
    @State private var error = ""
    @State private var opened: ThreadPick?

    var body: some View {
        Screen("Assistance", onClose: onClose) {
            Button { opened = ThreadPick(id: "new", thread: nil) } label: { Label("Écrire à l’équipe", systemImage: "bubble.left.and.bubble.right") }
                .buttonStyle(GoldButtonStyle())
            ErrorText(message: error)
            if !threads.isEmpty {
                FoldGroup("Vos discussions") {
                    ForEach(Array(threads.prefix(5).enumerated()), id: \.offset) { index, t in
                        if index > 0 { Divider().background(Theme.line) }
                        Button { opened = ThreadPick(id: t.s("id"), thread: t) } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(t.s("subject", "Demande")).font(.system(size: 15.5, weight: .semibold)).foregroundColor(.white).lineLimit(1)
                                    Text(t.a("messages").last?.s("text") ?? "").font(.system(size: 13.5)).foregroundColor(Theme.muted).lineLimit(1)
                                }
                                Spacer()
                                Text(webFormatIso(t.s("updatedAt"), "d MMM")).font(.system(size: 12.5)).foregroundColor(Theme.muted)
                            }.padding(.horizontal, 16).padding(.vertical, 13).contentShape(Rectangle())
                        }.buttonStyle(PlainButtonStyle())
                    }
                }
            }
            FoldGroup("Questions fréquentes") {
                ForEach(Array(driverFaq.enumerated()), id: \.offset) { index, item in
                    if index > 0 { Divider().background(Theme.line) }
                    Fold(title: item.0, text: item.1)
                }
            }
        }
        .task { await load() }
        .sheet(item: $opened) { pick in
            WebConversationView(thread: pick.thread) { _ in opened = nil; Task { await load() } }
        }
    }

    private func load() async {
        do { threads = try await NativeAPI.shared.call("GET", "/drivers/me/inbox?page=1").a("threads"); error = "" }
        catch { self.error = error.localizedDescription }
    }
}

/// « Sécurité & Charte » : agir vite, savoir quoi faire, connaître les règles.
struct SafetyView: View {
    @State private var sos = false
    @State private var report = false

    var body: some View {
        Screen("Sécurité & Charte") {
            Button { call("112") } label: {
                HStack(spacing: 14) {
                    Image(systemName: "phone.fill").font(.system(size: 20))
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Appeler les secours").font(.system(size: 17, weight: .bold))
                        Text("112 · gratuit, 24 h/24").font(.system(size: 13.5)).opacity(0.85)
                    }
                    Spacer()
                }.foregroundColor(.white).padding(18).background(RoundedRectangle(cornerRadius: 18).fill(Color(sd: 0xC93A3A)))
            }.buttonStyle(PlainButtonStyle())
            HStack(spacing: 10) {
                Button { sos = true } label: { Text("Autres numéros") }.buttonStyle(GoldButtonStyle(filled: false))
                Button { report = true } label: { Text("Signaler") }.buttonStyle(GoldButtonStyle(filled: false))
            }
            FoldGroup("Que faire si…") {
                Fold(title: "J’ai un accident", text: "1. Arrêtez-vous, allumez les feux de détresse et mettez tout le monde à l’abri.\n2. S’il y a un blessé, appelez le 112 et ne le déplacez pas.\n3. Remplissez un constat et prenez des photos.\n4. Prévenez votre assureur, puis écrivez-nous avec « Signaler ».", icon: "car.side")
                Divider().background(Theme.line)
                Fold(title: "Un client est agressif", text: "Ne répondez pas à la provocation. Arrêtez-vous dans un endroit éclairé et fréquenté, puis demandez-lui de descendre. En cas de menace, sortez du véhicule si vous le pouvez et appelez le 17. Signalez-nous ensuite la course.", icon: "exclamationmark.triangle")
                Divider().background(Theme.line)
                Fold(title: "Un objet a été oublié", text: "Gardez-le en lieu sûr et signalez-le-nous avec l’heure de la course : nous ferons le lien avec le client. N’utilisez jamais le téléphone ou les papiers trouvés.", icon: "bag")
                Divider().background(Theme.line)
                Fold(title: "Je me sens fatigué", text: "Passez hors ligne et faites une pause. Sur un long trajet, arrêtez-vous au moins toutes les 2 heures. Une course refusée ne vous pénalise pas.", icon: "moon")
            }
            FoldGroup("Les bons réflexes") {
                Fold(title: "Avant la course", text: "Vérifiez le prénom du client avant qu’il monte. Contrôlez les ceintures, les pneus et la propreté du véhicule. Réglez le GPS à l’arrêt.", icon: "1.circle")
                Divider().background(Theme.line)
                Fold(title: "Pendant la course", text: "Ceinture pour tous, téléphone sur son support, limitations respectées. Les enfants de moins de 10 ans voyagent à l’arrière, si possible dans un siège adapté à leur taille.", icon: "2.circle")
                Divider().background(Theme.line)
                Fold(title: "Après la course", text: "Déposez le client dans un endroit sûr, côté trottoir. Regardez la banquette arrière avant de repartir et terminez la course dans l’app.", icon: "3.circle")
            }
            FoldGroup("Charte du chauffeur") {
                Fold(title: "Respect et accueil", text: "Aucune discrimination : origine, religion, handicap, genre ou destination. Un chien guide ou d’assistance est toujours accepté. Le numéro et l’adresse d’un client ne servent qu’à la course.", icon: "person.2")
                Divider().background(Theme.line)
                Fold(title: "Tolérance zéro", text: "Alcool, stupéfiants, violence, harcèlement ou prêt de votre compte à une autre personne : votre compte peut être suspendu.", icon: "xmark.shield")
                Divider().background(Theme.line)
                Fold(title: "Règles VTC", text: "Réservation obligatoire avant chaque prise en charge : pas de maraude, même si on vous fait signe. Carte professionnelle, macaron, assurance et justificatif de réservation à présenter en cas de contrôle. Votre feuille de route est dans le menu.", icon: "doc.text")
            }
            Button("Lire les conditions d’utilisation") { if let u = URL(string: "https://strasdrive.fr/terms") { UIApplication.shared.open(u) } }
                .font(.system(size: 14.5, weight: .semibold)).foregroundColor(Theme.muted).frame(maxWidth: .infinity).padding(.top, 6)
        }
        .sheet(isPresented: $sos) { SOSView() }
        .sheet(isPresented: $report) { WebConversationView(thread: nil) { _ in report = false } }
    }

    private func call(_ number: String) { if let u = URL(string: "tel://\(number)") { UIApplication.shared.open(u) } }
}

// MARK: - Chauffeur : Gold, destination, feuille de route, notes

/// Abonnement Gold géré entièrement ici : état, prix, prochain paiement, carte, factures, résiliation.
struct GoldView: View {
    @State private var account: JSON = [:]
    @State private var loading = true
    @State private var busy = false
    @State private var error = ""
    @State private var info = ""
    @State private var form: PayForm?
    @State private var confirmCancel = false
    @State private var allInvoices = false

    private var active: Bool { account.b("gold") }
    private var price: String { euro(account.d("monthlyCents", 1999) / 100) }
    private var subscribed: Bool { ["trialing", "active", "past_due"].contains(account.s("status")) }

    /// Gold offert, sans abonnement payant à côté : rien à payer ni à résilier.
    private var free: Bool { account.b("included") && !subscribed }

    var body: some View {
        Screen("StrasDrive Gold") {
            if loading { ProgressView().frame(maxWidth: .infinity) }
            ErrorText(message: error)
            if !info.isEmpty { Text(info).font(.system(size: 14.5)).foregroundColor(Theme.ok) }
            if !account.isEmpty {
                state
                if subscribed { payment }
                if !free { actions }
                if account.b("included") && subscribed { Text("Gold est aussi offert sur votre compte. Si vous résiliez, vous gardez 0 % sur vos clients favoris, mais plus les 5 % sur les autres courses.").font(.system(size: 13.5)).foregroundColor(Theme.muted).fixedSize(horizontal: false, vertical: true) }
                benefits
                invoices
            }
        }
        .sheet(item: $form) { f in PaySheet(form: f) { card in finish(f, card) } }
        .alert("Résilier StrasDrive Gold ?", isPresented: $confirmCancel) {
            Button("Résilier", role: .destructive) { act("cancel") }
            Button("Garder Gold", role: .cancel) {}
        } message: { Text("Vous gardez Gold jusqu’à la fin de la période en cours. Rien ne sera prélevé ensuite.") }
        .task { await load(["action": "refresh"], quiet: true) }
    }

    private var state: some View {
        Card {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Image(systemName: "crown").font(.system(size: 20)).foregroundColor(.white)
                    Spacer()
                    Text(label).font(.system(size: 13, weight: .bold)).foregroundColor(tint)
                        .padding(.horizontal, 12).padding(.vertical, 6).background(Capsule().fill(tint.opacity(0.14)))
                }
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(free ? "Offert" : price).font(.system(size: 34, weight: .bold)).foregroundColor(.white)
                    if !free { Text("par mois").font(.system(size: 15)).foregroundColor(Theme.muted) }
                }
                Text(sentence).font(.system(size: 14.5)).foregroundColor(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var label: String {
        if free { return "Actif" }
        if account.b("canceling") && active { return "Résilié" }
        switch account.s("status") {
        case "trialing": return "Essai gratuit"
        case "active": return "Actif"
        case "past_due": return "Paiement refusé"
        default: return "Inactif"
        }
    }
    private var tint: Color {
        if account.s("status") == "past_due" { return Theme.danger }
        if account.b("canceling") && active { return Theme.warning }
        return active || free ? Theme.ok : Theme.muted
    }
    private var sentence: String {
        if free { return "Gold est offert sur votre compte : aucun prélèvement." }
        if account.b("canceling") && active { return "Actif jusqu’au \(day(account.s("endsAt"))), puis plus aucun prélèvement." }
        switch account.s("status") {
        case "trialing": return account.has("renewsAt") ? "Gratuit jusqu’au \(day(account.s("renewsAt"))), puis \(price) par mois." : "Gratuit jusqu’au \(day(account.s("endsAt")))."
        case "active": return "Prochain paiement de \(price) le \(day(account.s("renewsAt")))."
        case "past_due": return "Votre banque a refusé le dernier paiement. Changez de carte pour garder Gold."
        default: return "Développez votre clientèle privée et retrouvez vos clients favoris en priorité."
        }
    }

    @ViewBuilder private var benefits: some View {
        Text(active || free ? "Vos avantages" : "Ce que Gold vous apporte").font(.system(size: 18, weight: .bold)).foregroundColor(.white).padding(.top, 8)
        VStack(spacing: 0) {
            benefit("qrcode", "0 % sur vos clients favoris", account.b("included") ? "Aucune commission quand un client qui vous a mis en favori voyage avec vous." : "Aucune commission quand un client qui vous a mis en favori voyage avec vous, dès le premier paiement.")
            if !free { benefit("percent", "5 % sur les autres courses", "Au lieu de 10 % sans Gold, dès le premier paiement.") }
            benefit("clock", "45 secondes rien que pour vous", "La demande d’un client favori vous est proposée à vous seul en premier.")
            benefit("person.2", "Votre clientèle à vous", "Partagez votre QR code : vos clients favoris vous retrouvent en premier.")
            benefit("tram", "Trafic en direct", "Arrivées des trains et des avions, pour savoir où aller et quand.")
            benefit("airplane", "Courses avec retour possible", "Des courses vers la gare ou l’aéroport, au moment des arrivées. Le retour dépend des réservations.")
            if account.b("included") { benefit("star", "Vous passez en premier", "Votre compte est prioritaire : une nouvelle course vous est proposée avant les autres si vous êtes à portée.") }
            if free { benefit("percent", "10 % sur les autres courses", "La commission normale. Les 5 % sont réservés à l’abonnement payant.") }
        }
        .padding(.vertical, 6).background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 18)).overlay(RoundedRectangle(cornerRadius: 18).stroke(Theme.line, lineWidth: 1))
    }

    private func benefit(_ icon: String, _ title: String, _ text: String) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: icon).font(.system(size: 17)).foregroundColor(.white)
                .frame(width: 40, height: 40).background(RoundedRectangle(cornerRadius: 12).fill(Color.white.opacity(0.11)))
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.system(size: 15.5, weight: .semibold)).foregroundColor(.white)
                Text(text).font(.system(size: 13.5)).foregroundColor(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }.padding(.horizontal, 14).padding(.vertical, 10)
    }

    private var payment: some View {
        let card = account.o("card")
        return Card {
            HStack(spacing: 14) {
                Image(systemName: "creditcard").font(.system(size: 19)).foregroundColor(Theme.cardBlue)
                VStack(alignment: .leading, spacing: 2) {
                    Text(card.isEmpty ? "Aucune carte" : RiderCards.label(card)).font(.system(size: 16, weight: .semibold)).foregroundColor(.white)
                    Text(card.isEmpty ? "Ajoutez-en une pour continuer après l’essai" : "Expire \(card.i("expMonth"))/\(card.i("expYear"))").font(.system(size: 13)).foregroundColor(Theme.muted)
                }
                Spacer()
                Button(card.isEmpty ? "Ajouter" : "Changer") { act("card") }.font(.system(size: 14.5, weight: .semibold)).foregroundColor(.white)
                    .padding(.horizontal, 14).padding(.vertical, 9).background(Capsule().fill(Theme.raised)).disabled(busy)
            }
        }
    }

    @ViewBuilder private var actions: some View {
        if !subscribed {
            Button { act("start") } label: { if busy { ProgressView() } else { Text(account.b("trialAvailable") ? "Essayer \(account.i("trialDays", 7)) jours gratuits" : "Activer Gold · \(price) par mois") } }
                .buttonStyle(GoldButtonStyle()).disabled(busy)
            Text(account.b("trialAvailable") ? "Sans carte. Ensuite \(price) par mois si vous en ajoutez une." : "Sans engagement, résiliable ici à tout moment.").font(.system(size: 13)).foregroundColor(Theme.muted)
        } else if account.b("canceling") {
            Button { act("resume") } label: { if busy { ProgressView() } else { Text("Reprendre mon abonnement") } }.buttonStyle(GoldButtonStyle()).disabled(busy)
        } else {
            Button { confirmCancel = true } label: { if busy { ProgressView() } else { Text("Résilier") } }.buttonStyle(GoldButtonStyle(filled: false, danger: true)).disabled(busy)
        }
    }

    @ViewBuilder private var invoices: some View {
        let list = account.a("invoices")
        if !list.isEmpty {
            Text("Factures").font(.system(size: 18, weight: .bold)).foregroundColor(.white).padding(.top, 8)
            VStack(spacing: 0) {
                ForEach(Array(list.prefix(allInvoices ? 100 : 4).enumerated()), id: \.offset) { index, f in
                    if index > 0 { Divider().background(Theme.line) }
                    Button { if let u = URL(string: f.s("pdf")) { UIApplication.shared.open(u) } } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(day(f.s("createdAt"))).font(.system(size: 15, weight: .semibold)).foregroundColor(.white)
                                Text(f.s("status") == "paid" ? "Payée" : "À payer").font(.system(size: 13)).foregroundColor(f.s("status") == "paid" ? Theme.muted : Theme.danger)
                            }
                            Spacer()
                            Text(euro(f.d("cents") / 100)).font(.system(size: 15, weight: .semibold)).foregroundColor(.white)
                            Image(systemName: "arrow.down.circle").foregroundColor(Theme.muted)
                        }.padding(.horizontal, 16).padding(.vertical, 12).contentShape(Rectangle())
                    }.buttonStyle(PlainButtonStyle()).disabled(f.s("pdf").isEmpty)
                }
            }
            .background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 18)).overlay(RoundedRectangle(cornerRadius: 18).stroke(Theme.line, lineWidth: 1))
            if list.count > 4 && !allInvoices { Button("Voir toutes les factures") { allInvoices = true }.font(.system(size: 14.5, weight: .semibold)).foregroundColor(.white) }
        }
    }

    private func day(_ iso: String) -> String { webFormatIso(iso, "d MMMM yyyy") }

    private func act(_ action: String) { Task { await load(["action": action]) } }

    private func finish(_ f: PayForm, _ card: String) {
        Task { await load(f.type == "setup" ? ["action": "card-save", "paymentMethodId": card] : ["action": "refresh"]) }
    }

    private func load(_ body: JSON, quiet: Bool = false) async {
        guard !busy else { return }
        busy = true; error = ""; info = ""
        do {
            var res: JSON
            do { res = try await NativeAPI.shared.call("POST", "/drivers/me/gold/account", body: body) }
            catch { if quiet { res = try await NativeAPI.shared.call("GET", "/drivers/me/gold/account") } else { throw error } }
            if res.has("form") {
                let f = res.o("form")
                form = try PayForm(title: f.s("type") == "setup" ? "Carte de l’abonnement" : "Activer Gold",
                                   button: f.s("type") == "setup" ? "Enregistrer la carte" : "Payer \(price) par mois", type: f.s("type"), from: f)
            }
            if res.has("account") { account = res.o("account") }
            info = res.s("message")
        } catch { self.error = error.localizedDescription }
        busy = false; loading = false
    }
}

struct DestinationModeView: View {
    @State private var status: JSON = [:]
    @State private var loading = true
    @State private var error = ""
    @State private var picking = false

    private var active: Bool { status.b("active") || status.s("status") == "active" }

    var body: some View {
        Screen("Mode destination") {
            if loading { ProgressView() }
            ErrorText(message: error)
            Card {
                VStack(alignment: .leading, spacing: 6) {
                    Text(active ? "Mode destination actif" : "Mode destination inactif").font(.system(size: 20, weight: .bold))
                        .foregroundColor(active ? Theme.ok : .white)
                    if active, !status.o("target").s("address").isEmpty { Text(status.o("target").s("address")).foregroundColor(Theme.muted) }
                    Text("Ne recevez que les courses qui vont dans votre direction.").foregroundColor(Theme.muted).font(.system(size: 14))
                }
            }
            if active {
                Button { send(["action": "deactivate"]) } label: { Text("Désactiver") }
                    .buttonStyle(GoldButtonStyle(filled: false, danger: true))
            } else {
                Button { picking = true } label: { Text("Choisir une destination") }.buttonStyle(GoldButtonStyle())
            }
        }
        .sheet(isPresented: $picking) {
            PlaceSearchView(title: "Ma destination") { p in
                send(["action": "activate", "target": ["address": p.address.isEmpty ? p.name : p.address, "lat": p.lat, "lng": p.lng]])
            }
        }
        .onAppear { load() }
    }

    private func load() {
        Task {
            do { status = try await NativeAPI.shared.call("GET", "/drivers/me/destination") }
            catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func send(_ body: JSON) {
        Task {
            do { status = try await NativeAPI.shared.call("POST", "/drivers/me/destination", body: body) }
            catch { self.error = error.localizedDescription }
        }
    }
}

struct WaybillView: View {
    @State private var doc: JSON = [:]
    @State private var operatorInfo: JSON = [:]
    @State private var loading = true
    @State private var error = ""

    var body: some View {
        Screen("Feuille de route") {
            if loading { ProgressView() }
            ErrorText(message: error)
            if doc.isEmpty && !loading { Text("Aucune course en cours : pas de feuille de route.").foregroundColor(Theme.muted) }
            if !doc.isEmpty {
                Card {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(doc.keys.sorted(), id: \.self) { key in
                            if let value = doc[key] as? String, !value.isEmpty { Row(title: key, value: value) }
                        }
                    }
                }
            }
        }
        .onAppear {
            Task {
                do {
                    let res = try await NativeAPI.shared.call("GET", "/drivers/me/waybill")
                    doc = res.o("document"); operatorInfo = res.o("operator")
                } catch { self.error = error.localizedDescription }
                loading = false
            }
        }
    }
}

struct RatingsView: View {
    @State private var data: JSON = [:]
    @State private var loading = true
    @State private var error = ""

    var body: some View {
        Screen("Mes notes") {
            if loading { ProgressView() }
            ErrorText(message: error)
            if data.b("locked") {
                Card { Text("Vos notes s’affichent après \(data.i("threshold")) courses notées (\(data.i("count")) pour l’instant).").foregroundColor(Theme.muted) }
            } else if !data.isEmpty {
                Card {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("★ \(String(format: "%.2f", data.d("average")))").font(.system(size: 34, weight: .bold)).foregroundColor(Theme.accent)
                        Text("\(data.i("count")) courses notées").foregroundColor(Theme.muted)
                    }
                }
                ForEach(Array(data.a("distribution").enumerated()), id: \.offset) { _, row in
                    Card { Row(title: "\(row.i("stars")) étoiles", value: "\(row.i("count"))") }
                }
                ForEach(Array(data.a("comments").enumerated()), id: \.offset) { _, c in
                    Card { Text(c.s("comment", c.s("text"))).foregroundColor(Theme.text).font(.system(size: 14)) }
                }
            }
        }
        .onAppear {
            Task {
                do { data = try await NativeAPI.shared.call("GET", "/drivers/me/ratings") }
                catch { self.error = error.localizedDescription }
                loading = false
            }
        }
    }
}

// MARK: - Photo dans le chat

struct PhotoPicker: UIViewControllerRepresentable {
    let onPick: (Data) -> Void
    func makeUIViewController(context: Context) -> PHPickerViewController {
        var config = PHPickerConfiguration()
        config.filter = .images
        config.selectionLimit = 1
        let picker = PHPickerViewController(configuration: config)
        picker.delegate = context.coordinator
        return picker
    }
    func updateUIViewController(_ vc: PHPickerViewController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(onPick) }
    final class Coordinator: NSObject, PHPickerViewControllerDelegate {
        let onPick: (Data) -> Void
        init(_ onPick: @escaping (Data) -> Void) { self.onPick = onPick }
        func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
            picker.dismiss(animated: true)
            guard let item = results.first?.itemProvider, item.canLoadObject(ofClass: UIImage.self) else { return }
            item.loadObject(ofClass: UIImage.self) { object, _ in
                guard let image = object as? UIImage else { return }
                let small = image.scaledDown(to: 1600)
                if let data = small.jpegData(compressionQuality: 0.7) { DispatchQueue.main.async { self.onPick(data) } }
            }
        }
    }
}

extension UIImage {
    func scaledDown(to maxSide: CGFloat) -> UIImage {
        let longest = max(size.width, size.height)
        guard longest > maxSide else { return self }
        let ratio = maxSide / longest
        let newSize = CGSize(width: size.width * ratio, height: size.height * ratio)
        return UIGraphicsImageRenderer(size: newSize).image { _ in draw(in: CGRect(origin: .zero, size: newSize)) }
    }
}

// MARK: - Bandeau hors connexion

final class NetworkWatcher: ObservableObject {
    @Published var offline = false
    private let monitor = NWPathMonitor()
    init() {
        monitor.pathUpdateHandler = { [weak self] path in
            DispatchQueue.main.async { self?.offline = path.status != .satisfied }
        }
        monitor.start(queue: DispatchQueue(label: "sd.network"))
    }
}

struct OfflineBanner: View {
    @StateObject private var watcher = NetworkWatcher()
    var body: some View {
        if watcher.offline {
            Text("Hors connexion — certaines actions sont indisponibles")
                .font(.system(size: 13, weight: .semibold)).foregroundColor(.black)
                .frame(maxWidth: .infinity).padding(.vertical, 6).background(Theme.accent)
        }
    }
}

// MARK: - Notifications : jeton push et rappels de réservation

enum NativePush {
    static let tokenNotification = Notification.Name("StrasDriveAPNsToken")
    private static var observer: NSObjectProtocol?
    static var lastToken: String?

    static func start() {
        OfferActionHandler.install()
        Task { @MainActor in CallCenter.shared.register() }
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound]) { granted, _ in
            guard granted else { return }
            DispatchQueue.main.async { UIApplication.shared.registerForRemoteNotifications() }
        }
        if observer == nil {
            observer = NotificationCenter.default.addObserver(forName: tokenNotification, object: nil, queue: .main) { note in
                guard let token = note.object as? String else { return }
                lastToken = token
                send(token)
            }
        }
        if let token = lastToken { send(token) }
    }

    private static func send(_ token: String) {
        Task { _ = try? await NativeAPI.shared.call("POST", "/notifications/push-token", body: ["token": token, "platform": "ios"]) }
    }

    /// Rappel 30 minutes avant chaque réservation acceptée.
    static func scheduleReminders(_ reservations: [JSON]) {
        let center = UNUserNotificationCenter.current()
        center.getPendingNotificationRequests { pending in
            let old = pending.map { $0.identifier }.filter { $0.hasPrefix("resa-") }
            center.removePendingNotificationRequests(withIdentifiers: old)
            let iso = ISO8601DateFormatter()
            iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            let plain = ISO8601DateFormatter()
            for r in reservations {
                let raw = r.s("scheduled_at")
                guard let when = iso.date(from: raw) ?? plain.date(from: raw) else { continue }
                let fire = when.addingTimeInterval(-30 * 60).timeIntervalSinceNow
                if fire < 5 { continue }
                let content = UNMutableNotificationContent()
                content.title = "Réservation dans 30 minutes"
                content.body = r.s("pickup_address")
                content.sound = .default
                let trigger = UNTimeIntervalNotificationTrigger(timeInterval: fire, repeats: false)
                center.add(UNNotificationRequest(identifier: "resa-\(r.s("id"))", content: content, trigger: trigger))
            }
        }
    }
}

// MARK: - Bouton « Accepter » sur la notification d'offre (catégorie RIDE_OFFER envoyée par le serveur)

final class OfferActionHandler: NSObject, UNUserNotificationCenterDelegate {
    static let shared = OfferActionHandler()
    static let acceptAction = "ACCEPT_OFFER"
    /// Délégué précédent (Capacitor) : tout ce qui n'est pas le bouton « Accepter » lui est transmis.
    private weak var next: UNUserNotificationCenterDelegate?

    /// Enregistre le bouton et s'intercale devant le délégué existant. Rappelée à chaque démarrage : sans effet si déjà en place.
    static func install() {
        let center = UNUserNotificationCenter.current()
        // Sans ouvrir l'appli ni déverrouiller : l'acceptation part depuis l'écran verrouillé.
        let accept = UNNotificationAction(identifier: acceptAction, title: "Accepter", options: [])
        center.getNotificationCategories { existing in
            let others = existing.filter { $0.identifier != "RIDE_OFFER" }
            center.setNotificationCategories(others.union([UNNotificationCategory(identifier: "RIDE_OFFER", actions: [accept], intentIdentifiers: [], options: [])]))
        }
        let swap = {
            if center.delegate === shared { return }
            shared.next = center.delegate
            center.delegate = shared
        }
        // Avant la fin du lancement (bouton touché appli fermée), le délégué doit être posé tout de suite.
        if Thread.isMainThread { swap() } else { DispatchQueue.main.async(execute: swap) }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        if let next, next.responds(to: #selector(UNUserNotificationCenterDelegate.userNotificationCenter(_:willPresent:withCompletionHandler:))) {
            next.userNotificationCenter?(center, willPresent: notification, withCompletionHandler: completionHandler)
        } else {
            completionHandler([.banner, .sound])
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler completionHandler: @escaping () -> Void) {
        guard response.actionIdentifier == Self.acceptAction else {
            if let next, next.responds(to: #selector(UNUserNotificationCenterDelegate.userNotificationCenter(_:didReceive:withCompletionHandler:))) {
                next.userNotificationCenter?(center, didReceive: response, withCompletionHandler: completionHandler)
            } else { completionHandler() }
            return
        }
        let rideId = response.notification.request.content.userInfo["rideId"] as? String ?? ""
        guard !rideId.isEmpty else { completionHandler(); return }
        var task = UIBackgroundTaskIdentifier.invalid
        task = UIApplication.shared.beginBackgroundTask { UIApplication.shared.endBackgroundTask(task) }
        Task {
            let title: String, body: String
            do {
                _ = try await NativeAPI.shared.call("POST", "/rides/\(rideId)/accept", body: [:])
                title = "Course acceptée"; body = "Ouvrez StrasDrive pour partir vers le client."
            } catch {
                title = "Course non acceptée"; body = error.localizedDescription
            }
            let content = UNMutableNotificationContent()
            content.title = title
            content.body = body
            try? await center.add(UNNotificationRequest(identifier: "offer-result-\(rideId)", content: content, trigger: nil))
            await MainActor.run {
                completionHandler()
                UIApplication.shared.endBackgroundTask(task)
            }
        }
    }
}

enum ReviewPrompt {
    /// Demande l'avis App Store après 5 courses terminées, au plus tous les 120 jours.
    static func noteCompletedRide() {
        let d = UserDefaults.standard
        let count = d.integer(forKey: "sd-native-completed") + 1
        d.set(count, forKey: "sd-native-completed")
        let last = d.double(forKey: "sd-native-review-at")
        guard count >= 5, Date().timeIntervalSince1970 - last > 120 * 86400 else { return }
        d.set(Date().timeIntervalSince1970, forKey: "sd-native-review-at")
        if let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first {
            SKStoreReviewController.requestReview(in: scene)
        }
    }
}
