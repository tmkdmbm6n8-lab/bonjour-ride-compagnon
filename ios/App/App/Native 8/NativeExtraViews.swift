import SwiftUI
import Network
import UserNotifications
import StoreKit
import PhotosUI
import CoreLocation
import AVFoundation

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
        }.buttonStyle(TapStyle())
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
                        }.buttonStyle(TapStyle())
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
            }.buttonStyle(TapStyle())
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
                Fold(title: "Règles VTC", text: "Réservation obligatoire avant chaque prise en charge : pas de maraude, même si on vous fait signe. Carte professionnelle, macaron, assurance et justificatif de réservation à présenter en cas de contrôle. Pendant la course, votre feuille de route s'ouvre avec le bouton blanc sur la carte.", icon: "doc.text")
            }
            Button("Lire les conditions d’utilisation") { AppPage.open("https://strasdrive.fr/terms") }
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

    /// Accès sans abonnement payant : rien à payer ni à résilier.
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
                    Text(free ? "Gold" : price).font(.system(size: 34, weight: .bold)).foregroundColor(.white)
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
        if free { return "Votre accès Gold est actif." }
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
                    Button { AppPage.open(f.s("pdf")) } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(day(f.s("createdAt"))).font(.system(size: 15, weight: .semibold)).foregroundColor(.white)
                                Text(f.s("status") == "paid" ? "Payée" : "À payer").font(.system(size: 13)).foregroundColor(f.s("status") == "paid" ? Theme.muted : Theme.danger)
                            }
                            Spacer()
                            Text(euro(f.d("cents") / 100)).font(.system(size: 15, weight: .semibold)).foregroundColor(.white)
                            Image(systemName: "arrow.down.circle").foregroundColor(Theme.muted)
                        }.padding(.horizontal, 16).padding(.vertical, 12).contentShape(Rectangle())
                    }.buttonStyle(TapStyle()).disabled(f.s("pdf").isEmpty)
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

/// Feuille de route : disponible de l'acceptation à la fin de la course, depuis le bouton blanc sur la carte.
struct WaybillView: View {
    @Environment(\.presentationMode) private var presentation
    @State private var doc: JSON = [:]
    @State private var company: [String: String] = [:]
    @State private var loading = true
    @State private var saving = false
    @State private var full = false
    @State private var error = ""

    private var missing: [String] { doc["missing"] as? [String] ?? [] }
    private var ready: Bool { !doc.isEmpty && missing.isEmpty && !doc.b("isTest") }
    private var needsCompany: Bool { ["legalName", "address", "phone"].contains { doc.o("operator").s($0).isEmpty } }

    var body: some View {
        ZStack {
            Theme.card.ignoresSafeArea()
            VStack(spacing: 14) {
                HStack {
                    Text("Feuille de route").font(.system(size: 21, weight: .bold)).foregroundColor(.white)
                    Spacer()
                    CloseX { presentation.wrappedValue.dismiss() }
                }
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        if loading { ProgressView().frame(maxWidth: .infinity) }
                        ErrorText(message: error)
                        if doc.isEmpty && !loading && error.isEmpty { Text("Elle s’affiche dès que vous acceptez une course.").foregroundColor(Theme.muted) }
                        if doc.b("isTest") { Text("Course fictive : ce document ne vaut pas réservation.").foregroundColor(Theme.warning).font(.system(size: 14)) }
                        if !doc.isEmpty { WaybillPaper(doc: doc, large: false) }
                        if !missing.isEmpty {
                            VStack(alignment: .leading, spacing: 5) {
                                Text("À compléter avant un contrôle").font(.system(size: 15, weight: .bold))
                                ForEach(missing, id: \.self) { Text("• \($0)").font(.system(size: 14)) }
                            }.foregroundColor(Theme.warning)
                        }
                        if !doc.isEmpty && needsCompany { companyForm }
                    }
                }
                if !doc.isEmpty {
                    HStack(spacing: 10) {
                        action("Montrer", "arrow.up.left.and.arrow.down.right", white: true) { full = true }
                        action("Partager", "square.and.arrow.up", white: false, share)
                    }.opacity(ready ? 1 : 0.4).disabled(!ready)
                }
            }.padding(18)
        }
        .preferredColorScheme(.dark)
        .fullScreenCover(isPresented: $full) {
            ZStack(alignment: .topTrailing) {
                Color.white.ignoresSafeArea()
                ScrollView { WaybillPaper(doc: doc, large: true) }
                Button { full = false } label: {
                    Image(systemName: "xmark").font(.system(size: 17, weight: .bold)).foregroundColor(.black).frame(width: 44, height: 44).background(Color(white: 0.93)).clipShape(Circle())
                }.padding(16).accessibilityLabel("Fermer")
            }.preferredColorScheme(.light)
        }
        .onAppear(perform: load)
    }

    private func action(_ title: String, _ icon: String, white: Bool, _ tap: @escaping () -> Void) -> some View {
        Button(action: tap) {
            Label(title, systemImage: icon).font(.system(size: 15.5, weight: .bold)).foregroundColor(white ? .black : .white)
                .frame(maxWidth: .infinity, minHeight: 50).background(Capsule().fill(white ? Color.white : Theme.raised))
        }.buttonStyle(TapStyle())
    }

    private var companyForm: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Votre entreprise").font(.system(size: 16, weight: .bold)).foregroundColor(.white)
            ForEach([("legalName", "Nom ou raison sociale"), ("address", "Adresse"), ("phone", "Téléphone")], id: \.0) { key, label in
                TextField(label, text: Binding(get: { company[key] ?? "" }, set: { company[key] = $0 }))
                    .keyboardType(key == "phone" ? .phonePad : .default).foregroundColor(.white)
                    .padding(.horizontal, 14).frame(minHeight: 50).background(RoundedRectangle(cornerRadius: 14).fill(Theme.raised))
            }
            action(saving ? "Enregistrement…" : "Enregistrer", "checkmark", white: false, save).disabled(saving)
        }
    }

    private func load() {
        Task {
            do {
                let res = try await NativeAPI.shared.call("GET", "/drivers/me/waybill")
                doc = res.o("document")
                for key in ["legalName", "address", "phone"] { company[key] = res.o("operator").s(key) }
                error = ""
            } catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func save() {
        saving = true; error = ""
        let body: JSON = ["operator": company as JSON]
        Task {
            do { _ = try await NativeAPI.shared.call("PATCH", "/drivers/me/operator", body: body); load() }
            catch { self.error = error.localizedDescription }
            saving = false
        }
    }

    /// Document noir sur blanc, au format A4.
    private func share() {
        let rows = (doc["rows"] as? [[String]]) ?? []
        let data = UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 595, height: 842)).pdfData { ctx in
            ctx.beginPage()
            var y: CGFloat = 56
            func write(_ text: String, _ size: CGFloat, _ weight: UIFont.Weight = .regular, _ color: UIColor = .black, gap: CGFloat = 8) {
                let attributes: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: size, weight: weight), .foregroundColor: color]
                let box = CGRect(x: 56, y: y, width: 483, height: 400)
                let height = (text as NSString).boundingRect(with: box.size, options: .usesLineFragmentOrigin, attributes: attributes, context: nil).height
                (text as NSString).draw(with: box, options: .usesLineFragmentOrigin, attributes: attributes, context: nil)
                y += height + gap
            }
            write("Justificatif de réservation préalable", 21, .bold)
            write("StrasDrive · VTC · Heures de Paris", 11, .regular, .darkGray, gap: 18)
            for row in rows where row.count == 2 {
                write(row[0], 10, .regular, .darkGray, gap: 1)
                write(row[1].isEmpty ? "Non renseigné" : row[1], 13, .semibold, gap: 10)
            }
            write("Arrêté du 6 août 2025 relatif au justificatif de la réservation préalable applicable aux VTC.", 9, .regular, .darkGray)
        }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("reservation-\(doc.s("reference").prefix(8)).pdf")
        do { try data.write(to: url); presentShare([url]) } catch { self.error = "Le PDF n’a pas pu être préparé. Réessayez." }
    }
}

private struct WaybillPaper: View {
    let doc: JSON
    let large: Bool
    var body: some View {
        let op = doc.o("operator"), client = doc.o("client")
        return VStack(alignment: .leading, spacing: large ? 15 : 12) {
            Text("Réservation VTC").font(.system(size: large ? 25 : 18, weight: .bold)).frame(minHeight: large ? 44 : 0)
            block("Client", client.s("name"), client.s("phone"))
            block("Réservée le", date("bookedAt"))
            block(doc.s("pickupMode") == "scheduled" ? "Prise en charge" : "Départ immédiat", date("pickupAt"))
            block("Départ", doc.s("pickup"))
            block("Arrivée", doc.s("dropoff"))
            block("Exploitant", op.s("legalName"), [op.s("address"), op.s("phone"), op.s("siren").isEmpty ? "" : "SIREN \(op.s("siren"))", op.s("revtc").isEmpty ? "" : "Registre VTC \(op.s("revtc"))"].filter { !$0.isEmpty }.joined(separator: "\n"))
            Text("Référence \(doc.s("reference"))").font(.system(size: 11)).foregroundColor(Color(white: 0.4))
        }
        .foregroundColor(.black).padding(20).frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.white).clipShape(RoundedRectangle(cornerRadius: large ? 0 : 24))
    }

    private func date(_ key: String) -> String { webFormatIso(doc.s(key), "d MMMM yyyy 'à' HH:mm") }

    private func block(_ label: String, _ value: String, _ more: String = "") -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Rectangle().fill(Color(white: 0.89)).frame(height: 1).padding(.bottom, large ? 11 : 8)
            Text(label).font(.system(size: large ? 14 : 12.5)).foregroundColor(Color(white: 0.4))
            Text(value.isEmpty ? "Non renseigné" : value).font(.system(size: large ? 21 : 16.5, weight: .bold))
            if !more.isEmpty { Text(more).font(.system(size: large ? 16.5 : 14)).lineSpacing(3) }
        }.fixedSize(horizontal: false, vertical: true)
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
            let info = response.notification.request.content.userInfo
            if info["type"] as? String == "ride_stop_check" { Task { @MainActor in StopCheck.reopen() }; completionHandler(); return }
            if info["type"] as? String == "ride_end_check", response.actionIdentifier == UNNotificationDefaultActionIdentifier {
                let rideId = info["rideId"] as? String ?? ""
                Task { @MainActor in await EndCheck.open(rideId) }
                completionHandler(); return
            }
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

// MARK: - Pages du client : briques communes

/// Passage d'un onglet à l'autre : trajet à refaire, réservation pour plus tard, chauffeur favori.
final class RiderFlow: ObservableObject {
    static let shared = RiderFlow()
    struct Trip { var pickup: Place?; var dropoff: Place? }
    @Published var tab = 0
    @Published var again: Trip?
    @Published var later: Trip?
    @Published var favorite = false
    func order(_ trip: Trip?, favorite: Bool = false) { self.favorite = favorite; again = trip; tab = 0 }
    func book(_ trip: Trip?) { later = trip; tab = 2 }
    static func place(_ j: JSON) -> Place? {
        guard j.has("lat"), j.has("lng"), !j.s("address").isEmpty else { return nil }
        return Place(name: j.s("address"), address: j.s("address"), lat: j.d("lat"), lng: j.d("lng"))
    }
}

func shortAddress(_ address: String) -> String {
    let first = address.split(separator: ",").first.map(String.init) ?? address
    return first.trimmingCharacters(in: .whitespaces)
}
func upperFirst(_ text: String) -> String { text.prefix(1).uppercased() + String(text.dropFirst()) }
func starText(_ value: Double) -> String { "★ " + String(format: "%.2f", value).replacingOccurrences(of: ".", with: ",") }

/// Position du client et son adresse ; nil s'il refuse la localisation.
func riderHere() async -> Place? {
    await MainActor.run { NativeLocation.shared.start(background: false) }
    var waited = 0
    while NativeLocation.shared.last == nil && waited < 16 { try? await Task.sleep(nanoseconds: 500_000_000); waited += 1 }
    guard let here = NativeLocation.shared.last else { return nil }
    let lat = here.coordinate.latitude, lng = here.coordinate.longitude
    var address = "Position actuelle"
    if let res = try? await NativeAPI.shared.call("GET", "/geo/search?reverse=1&lat=\(lat)&lng=\(lng)"), let first = res.a("results").first { address = first.s("address", address) }
    return Place(name: address, address: address, lat: lat, lng: lng)
}

struct RPBox<Content: View>: View {
    let content: Content
    init(@ViewBuilder _ content: () -> Content) { self.content = content() }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) { content }
            .padding(.horizontal, 14).frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 18))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }
}

struct RPPanel<Content: View>: View {
    let content: Content
    init(@ViewBuilder _ content: () -> Content) { self.content = content() }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) { content }
            .padding(16).frame(maxWidth: .infinity, alignment: .leading)
            .background(LinearGradient(colors: [Color(sd: 0x1F1F23), Color(sd: 0x141416)], startPoint: .top, endPoint: .bottom))
            .clipShape(RoundedRectangle(cornerRadius: 20))
            .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }
}

struct RPLine: View { var body: some View { Rectangle().fill(Color(sd: 0x242428)).frame(height: 1) } }

struct RPTitle: View {
    let text: String
    var side: String = ""
    var body: some View {
        HStack {
            Text(text).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white)
            Spacer()
            if !side.isEmpty { Text(side).font(.system(size: 15)).foregroundColor(Theme.muted) }
        }.padding(.horizontal, 2).padding(.top, 6)
    }
}

struct RPIcon: View {
    let icon: String
    var danger = false
    var body: some View {
        Image(systemName: icon).font(.system(size: 17)).foregroundColor(danger ? Theme.danger : .white)
            .frame(width: 42, height: 42)
            .background(RoundedRectangle(cornerRadius: 13).fill(danger ? Theme.danger.opacity(0.12) : Color(sd: 0x242428)))
    }
}

struct RPDate: View {
    let iso: String
    var body: some View {
        VStack(spacing: 0) {
            Text(webFormatIso(iso, "d")).font(.system(size: 18, weight: .bold)).foregroundColor(.white)
            Text(webFormatIso(iso, "MMM").uppercased()).font(.system(size: 10, weight: .semibold)).foregroundColor(Theme.muted)
        }
        .frame(width: 46, height: 50).background(RoundedRectangle(cornerRadius: 14).fill(Color(sd: 0x242428)))
    }
}

struct RPText: View {
    let title: String
    var detail: String = ""
    var tint: Color = Theme.muted
    var titleTint: Color = .white
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.system(size: 15.5, weight: .bold)).foregroundColor(titleTint).lineLimit(1)
            if !detail.isEmpty { Text(detail).font(.system(size: 13)).foregroundColor(tint).lineLimit(1) }
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Ligne à toucher : icône, titre, détail, flèche.
struct RPLink: View {
    let icon: String, title: String
    var detail: String = ""
    var danger = false
    var square = true
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                if square { RPIcon(icon: icon, danger: danger) }
                else { Image(systemName: icon).font(.system(size: 18)).foregroundColor(danger ? Theme.danger : .white).frame(width: 24) }
                RPText(title: title, detail: detail, titleTint: danger ? Theme.danger : .white)
                Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundColor(Theme.muted)
            }.frame(minHeight: 62).contentShape(Rectangle())
        }.buttonStyle(TapStyle())
    }
}

struct RPButton: View {
    let title: String
    var icon: String = ""
    var white = true
    var tint: Color = .white
    var busy = false
    var height: CGFloat = 50
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 9) {
                if busy { ProgressView().tint(white ? .black : .white) }
                else {
                    if !icon.isEmpty { Image(systemName: icon).font(.system(size: 16, weight: .semibold)) }
                    Text(title).font(.system(size: height < 48 ? 14 : 15.5, weight: .bold)).lineLimit(1).minimumScaleFactor(0.75)
                }
            }
            .foregroundColor(white ? .black : tint).padding(.horizontal, 14)
            .frame(maxWidth: .infinity, minHeight: height)
            .background(Capsule().fill(white ? Color.white : Theme.raised))
            .overlay(Capsule().stroke(white ? Color.clear : Color(sd: 0x2F2F33), lineWidth: 1))
        }.buttonStyle(TapStyle()).disabled(busy)
    }
}

struct RPSmall: View {
    let title: String
    var white = false
    var tint: Color = .white
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Text(title).font(.system(size: 13.5, weight: .bold)).foregroundColor(white ? .black : tint)
                .padding(.horizontal, 15).frame(minHeight: 38).background(Capsule().fill(white ? Color.white : Color.white.opacity(0.08)))
        }.buttonStyle(TapStyle())
    }
}

struct RPRound: View {
    let icon: String
    var white = false
    let label: String
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 17, weight: .semibold)).foregroundColor(white ? .black : .white)
                .frame(width: 44, height: 44).background(Circle().fill(white ? Color.white : Theme.raised))
                .overlay(Circle().stroke(white ? Color.clear : Color(sd: 0x2F2F33), lineWidth: 1))
        }.buttonStyle(TapStyle()).accessibilityLabel(label)
    }
}

struct RPSegment: View {
    /// (valeur, texte, icône)
    let options: [(String, String, String)]
    @Binding var value: String
    var soft = false
    var body: some View {
        HStack(spacing: 0) {
            ForEach(options, id: \.0) { option in
                let on = option.0 == value
                Button { value = option.0 } label: {
                    HStack(spacing: 7) {
                        if !option.2.isEmpty { Image(systemName: option.2).font(.system(size: 14, weight: .semibold)) }
                        Text(option.1).font(.system(size: 14.5, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7)
                    }
                    .foregroundColor(on ? (soft ? .white : .black) : Theme.muted)
                    .frame(maxWidth: .infinity, minHeight: 42)
                    .background(Capsule().fill(on ? (soft ? Color.white.opacity(0.12) : Color.white) : Color.clear))
                    .contentShape(Capsule())
                }.buttonStyle(TapStyle())
            }
        }
        .padding(4).background(Capsule().fill(Theme.card)).overlay(Capsule().stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }
}

/// Départ et arrivée l'un sous l'autre ; chaque ligne ouvre la recherche d'adresse.
struct RPRoute: View {
    @Binding var pickup: Place?
    @Binding var dropoff: Place?
    var onError: (String) -> Void = { _ in }
    @State private var picking: Pick?
    @State private var locating = false
    private struct Pick: Identifiable { let id: String }
    var body: some View {
        HStack(spacing: 13) {
            VStack(spacing: 4) {
                Circle().fill(Color.white).frame(width: 10, height: 10)
                Rectangle().fill(Color(sd: 0x3A3A40)).frame(width: 2, height: 34)
                RoundedRectangle(cornerRadius: 2).fill(Color.white).frame(width: 10, height: 10)
            }
            VStack(spacing: 0) {
                HStack(spacing: 4) {
                    line(pickup, "Lieu de départ") { picking = Pick(id: "pickup") }
                    Button { locate() } label: {
                        Group { if locating { ProgressView().tint(.white) } else { Image(systemName: "scope").font(.system(size: 18)).foregroundColor(.white) } }
                            .frame(width: 44, height: 44)
                    }.buttonStyle(TapStyle()).disabled(locating).accessibilityLabel("Partir de ma position")
                }
                RPLine()
                line(dropoff, "Où allez-vous ?") { picking = Pick(id: "dropoff") }
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 4)
        .background(RoundedRectangle(cornerRadius: 18).fill(Theme.card))
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
        .sheet(item: $picking) { kind in
            PlaceSearchView(title: kind.id == "pickup" ? "Lieu de départ" : "Où allez-vous ?") { place in
                if kind.id == "pickup" { pickup = place } else { dropoff = place }
            }
        }
    }
    private func line(_ place: Place?, _ hint: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(place?.address ?? hint).font(.system(size: 15.5, weight: place == nil ? .regular : .semibold))
                .foregroundColor(place == nil ? Theme.muted : .white).lineLimit(1)
                .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading).contentShape(Rectangle())
        }.buttonStyle(TapStyle())
    }
    private func locate() {
        locating = true
        Task {
            let here = await riderHere()
            if let here = here { pickup = here } else { onError("Impossible d’obtenir votre position. Autorisez la localisation.") }
            locating = false
        }
    }
}

/// − 07:30 + : l'heure se touche aussi directement.
struct RPHour: View {
    @Binding var date: Date
    var body: some View {
        HStack {
            step("minus", -5)
            Spacer()
            DatePicker("", selection: $date, displayedComponents: .hourAndMinute).labelsHidden().colorScheme(.dark)
                .environment(\.locale, Locale(identifier: "fr_FR")).environment(\.timeZone, TimeZone(identifier: "Europe/Paris") ?? .current).scaleEffect(CGFloat(1.35))
            Spacer()
            step("plus", 5)
        }
        .padding(9).background(RoundedRectangle(cornerRadius: 18).fill(Theme.card))
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }
    private func step(_ icon: String, _ minutes: Double) -> some View {
        Button {
            let next = date.addingTimeInterval(minutes * 60)
            if webFormat(next, "yyyy-MM-dd") == webFormat(date, "yyyy-MM-dd") { date = next }
        } label: {
            Image(systemName: icon).font(.system(size: 18, weight: .semibold)).foregroundColor(.white)
                .frame(width: 48, height: 48).background(RoundedRectangle(cornerRadius: 14).fill(Color.white.opacity(0.08)))
        }.buttonStyle(TapStyle()).accessibilityLabel(minutes < 0 ? "5 minutes plus tôt" : "5 minutes plus tard")
    }
}

struct RPSwitch: View {
    let on: Bool
    let label: String
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            ZStack(alignment: on ? .trailing : .leading) {
                Capsule().fill(on ? Color.white : Color(sd: 0x3A3A40)).frame(width: 48, height: 29)
                Circle().fill(on ? Color.black : Color.white).frame(width: 23, height: 23).padding(.horizontal, 3)
            }
        }.buttonStyle(TapStyle()).accessibilityLabel(label).accessibilityValue(on ? "Activé" : "Désactivé")
    }
}

struct RPStep: View {
    let mark: String
    var tint: Color = .white
    let title: String, detail: String
    var body: some View {
        HStack(alignment: .top, spacing: 13) {
            Text(mark).font(.system(size: 14, weight: .heavy)).foregroundColor(tint == Theme.danger ? .white : .black)
                .frame(width: 30, height: 30).background(Circle().fill(tint))
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white)
                Text(detail).font(.system(size: 13)).foregroundColor(Theme.muted)
            }
            Spacer(minLength: 0)
        }.padding(.vertical, 9)
    }
}

struct RPHero<Content: View>: View {
    let icon: String, title: String, text: String
    var filled = false
    let content: Content
    init(icon: String, title: String, text: String, filled: Bool = false, @ViewBuilder _ content: () -> Content) {
        self.icon = icon; self.title = title; self.text = text; self.filled = filled; self.content = content()
    }
    var body: some View {
        VStack(spacing: 0) {
            Image(systemName: icon).font(.system(size: 30, weight: .semibold)).foregroundColor(filled ? .black : .white)
                .frame(width: 76, height: 76).background(Circle().fill(filled ? Color.white : Color.white.opacity(0.11)))
                .padding(9).background(Circle().fill(Color.white.opacity(0.05)))
            Text(title).font(.system(size: 20, weight: .bold)).foregroundColor(.white).padding(.top, 14)
            Text(text).font(.system(size: 14.5)).foregroundColor(Theme.muted).multilineTextAlignment(.center).padding(.top, 5).padding(.bottom, 14)
            content
        }
        .padding(16).frame(maxWidth: .infinity)
        .background(LinearGradient(colors: [Color(sd: 0x1F1F23), Color(sd: 0x141416)], startPoint: .top, endPoint: .bottom))
        .clipShape(RoundedRectangle(cornerRadius: 22)).overlay(RoundedRectangle(cornerRadius: 22).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }
}

struct RPEmpty: View {
    let text: String
    var body: some View { Text(text).font(.system(size: 14.5)).foregroundColor(Theme.muted).multilineTextAlignment(.center).frame(maxWidth: .infinity).padding(.vertical, 24) }
}

// MARK: - Prix d'une réservation

struct PriceSheet: View {
    let pickup: Place, dropoff: Place
    let summary: String, confirm: String
    /// Enregistre avec (gamme, paiement, prix).
    let onConfirm: (String, String, Double) async throws -> Void
    @Environment(\.presentationMode) private var presentation
    @State private var estimates: JSON?
    @State private var vehicle = "economy"
    @State private var payment = "cash"
    @State private var busy = false
    @State private var error = ""
    private let classes = [("economy", "Go", "Le trajet du quotidien"), ("comfort", "Comfort", "Plus d’espace, voiture récente"), ("pet", "Pet", "Avec votre animal"), ("xl", "XL", "Jusqu’à 8 passagers")]

    var body: some View {
        NavigationView {
            ZStack {
                Theme.bg.ignoresSafeArea()
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        Text(summary).font(.system(size: 14.5)).foregroundColor(Theme.muted)
                        if let found = estimates { list(found) } else if error.isEmpty { RPEmpty(text: "Calcul du prix…") }
                        RPSegment(options: [("cash", "Espèces", "banknote"), ("card", "Carte", "creditcard")], value: $payment)
                        Text(payment == "card" ? "Prix estimé aujourd’hui. Votre carte est vérifiée 10 minutes avant le départ." : "Prix estimé aujourd’hui. Vous payez le chauffeur à la fin de la course.")
                            .font(.system(size: 13)).foregroundColor(Theme.muted)
                        ErrorText(message: error)
                        RPButton(title: confirm, busy: busy) { save() }.opacity(estimates == nil ? 0.5 : 1).disabled(estimates == nil)
                    }.padding(16)
                }
            }.sheetBar("Votre prix") { presentation.wrappedValue.dismiss() }
        }
        .preferredColorScheme(.dark)
        .task { await load() }
    }

    private func list(_ found: JSON) -> some View {
        let shown = classes.filter { found.has($0.0) }
        return RPBox {
            ForEach(shown, id: \.0) { item in
                Button { vehicle = item.0 } label: {
                    HStack(spacing: 12) {
                        RPText(title: item.1, detail: item.2)
                        Text(euro(found.o(item.0).d("total"))).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white)
                        Image(systemName: vehicle == item.0 ? "largecircle.fill.circle" : "circle").font(.system(size: 21)).foregroundColor(vehicle == item.0 ? .white : Color(sd: 0x55585F))
                    }.frame(minHeight: 60).contentShape(Rectangle())
                }.buttonStyle(TapStyle())
            }
        }
    }

    private func load() async {
        do {
            let res = try await NativeAPI.shared.call("POST", "/rides/estimate", body: ["pickup": ["lat": pickup.lat, "lng": pickup.lng], "dropoff": ["lat": dropoff.lat, "lng": dropoff.lng]])
            guard res.has("estimates") else { throw NativeError(message: res.s("error", "Prix indisponible. Réessayez.")) }
            estimates = res.o("estimates")
        } catch { self.error = error.localizedDescription }
    }

    private func save() {
        guard let total = estimates?.o(vehicle).d("total"), !busy else { return }
        busy = true; error = ""
        Task {
            do { try await onConfirm(vehicle, payment, total); presentation.wrappedValue.dismiss() }
            catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

// MARK: - Mes courses (client)

struct RiderRidesView: View {
    @ObservedObject private var flow = RiderFlow.shared
    @State private var rides: [JSON] = []
    @State private var loading = true
    @State private var error = ""
    @State private var openId = ""
    @State private var receipt: IdentifiedJSON?
    @State private var detail: IdentifiedJSON?
    private let over = ["completed", "cancelled"]

    var body: some View {
        Screen("Mes courses") {
            if loading { ProgressView().frame(maxWidth: .infinity) }
            ErrorText(message: error)
            if !loading && rides.isEmpty && error.isEmpty {
                RPHero(icon: "car", title: "Aucune course pour le moment", text: "Elles apparaîtront ici après votre premier trajet.") { RPButton(title: "Commander une course") { flow.order(nil) } }
            }
            ForEach(Array(groups.enumerated()), id: \.offset) { _, group in
                if group.big, let ride = group.rides.first { big(ride) } else { small(group.rides) }
            }
        }
        .task { await load() }
        // Une seule grande à la fois ; la dernière course redevient grande quand on quitte l'onglet.
        .onChange(of: flow.tab) { _ in openId = "" }
        .onDisappear { if detail == nil { openId = "" } }
        .sheet(item: $receipt) { wrap in ReceiptView(ride: wrap.json) }
        .sheet(item: $detail) { wrap in RiderRideDetail(ride: wrap.json) }
    }

    private struct Group_ { let big: Bool; var rides: [JSON] }
    private var groups: [Group_] {
        let chosen = openId.isEmpty ? (rides.first?.s("id") ?? "") : openId
        var out: [Group_] = []
        for ride in rides {
            if ride.s("id") == chosen { out.append(Group_(big: true, rides: [ride])) }
            else if let last = out.last, !last.big { out[out.count - 1].rides.append(ride) }
            else { out.append(Group_(big: false, rides: [ride])) }
        }
        return out
    }

    private func big(_ ride: JSON) -> some View {
        let cancelled = ride.s("status") == "cancelled"
        let first = ride.s("id") == rides.first?.s("id")
        return VStack(spacing: 0) {
            RideThumb(ride: ride).frame(height: 150)
            Button { detail = IdentifiedJSON(json: ride) } label: {
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text((first ? "Dernière course · " : "") + rideDay(ride)).font(.system(size: 13)).foregroundColor(Theme.muted)
                        Text(shortAddress(ride.o("dropoff").s("address"))).font(.system(size: 17, weight: .bold)).foregroundColor(.white).lineLimit(1)
                        Text(cancelled ? "Annulée" : ride.o("driver").s("name").isEmpty ? "Terminée" : "avec \(ride.o("driver").s("name"))").font(.system(size: 13)).foregroundColor(cancelled ? Theme.danger : Theme.muted)
                    }
                    Spacer()
                    Text(ridePrice(ride)).font(.system(size: 18, weight: .bold)).foregroundColor(.white)
                    Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundColor(Theme.muted)
                }.padding(.horizontal, 15).padding(.vertical, 12).contentShape(Rectangle())
            }.buttonStyle(TapStyle())
            HStack(spacing: 9) {
                RPButton(title: "Refaire ce trajet", icon: "repeat", height: 44) { flow.order(rideTrip(ride)) }
                if ridePaid(ride) { RPButton(title: "Reçu", icon: "doc.plaintext", white: false, height: 44) { receipt = IdentifiedJSON(json: ride) }.frame(width: 118) }
            }.padding(.horizontal, 13).padding(.bottom, 13)
        }
        .background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 20))
        .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }

    private func small(_ list: [JSON]) -> some View {
        RPBox {
            ForEach(Array(list.enumerated()), id: \.offset) { i, ride in
                if i > 0 { RPLine() }
                Button { withAnimation(.easeInOut(duration: 0.22)) { openId = ride.s("id") } } label: {
                    HStack(spacing: 12) {
                        RPDate(iso: rideAt(ride))
                        RPText(title: shortAddress(ride.o("dropoff").s("address")), detail: "\(webFormatIso(rideAt(ride), "HH:mm")) · \(shortAddress(ride.o("pickup").s("address")))")
                        VStack(alignment: .trailing, spacing: 2) {
                            Text(ridePrice(ride)).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white)
                            if ride.s("status") == "cancelled" { Text("Annulée").font(.system(size: 13)).foregroundColor(Theme.danger) }
                        }
                    }.padding(.vertical, 9).contentShape(Rectangle())
                }.buttonStyle(TapStyle())
            }
        }
    }

    private func load() async {
        do {
            let res = try await NativeAPI.shared.call("GET", "/rides?view=rider&limit=50")
            rides = res.a("rides").filter { over.contains($0.s("status")) }; error = ""
        } catch { self.error = error.localizedDescription }
        loading = false
    }
}

func rideAt(_ ride: JSON) -> String { ride.s("completedAt").isEmpty ? ride.s("createdAt") : ride.s("completedAt") }
func rideDay(_ ride: JSON) -> String { webFormatIso(rideAt(ride), "EEEE d MMMM · HH:mm") }
func ridePaid(_ ride: JSON) -> Bool { ride.s("status") == "completed" || ride.o("fare").d("cancellationFee") > 0 }
func ridePrice(_ ride: JSON) -> String { euro(ride.s("status") == "completed" ? ride.o("fare").d("total") : ride.o("fare").d("cancellationFee")) }
func rideTrip(_ ride: JSON) -> RiderFlow.Trip { RiderFlow.Trip(pickup: RiderFlow.place(ride.o("pickup")), dropoff: RiderFlow.place(ride.o("dropoff"))) }

/// Petite carte du trajet.
struct RideThumb: View {
    let ride: JSON
    var body: some View {
        var offer: JSON = ["pickup": ride.o("pickup"), "dropoff": ride.o("dropoff")]
        if let line = ride.o("route")["geometry"] { offer["routeGeometry"] = line }
        return OfferMiniMap(offer: offer).allowsHitTesting(false).id(ride.s("id"))
    }
}

struct RiderRideDetail: View {
    let ride: JSON
    @Environment(\.presentationMode) private var presentation
    @State private var full: JSON?
    @State private var favoriteId = ""
    @State private var addable: [String] = []
    @State private var receipt = false
    @State private var help = false
    @State private var replace = false
    @State private var error = ""

    var body: some View {
        let r = full ?? ride
        return NavigationView {
            ZStack {
                Theme.bg.ignoresSafeArea()
                ScrollView {
                    VStack(alignment: .leading, spacing: 11) {
                        summary(r)
                        RPBox {
                            leg("Départ", r.o("pickup").s("address"), r.s("started_at"))
                            RPLine()
                            leg("Arrivée", r.o("dropoff").s("address"), r.s("completedAt"))
                        }
                        if r.has("driver") { driver(r) }
                        RPBox {
                            if ridePaid(r) { RPLink(icon: "doc.plaintext", title: "Reçu et facture", square: false) { receipt = true }; RPLine() }
                            RPLink(icon: "bubble.left", title: "Objet oublié ou question", square: false) { help = true }
                        }
                        if r.s("status") == "completed" { RideDisputeSection(ride: r) }
                        ErrorText(message: error)
                        RPButton(title: "Refaire ce trajet", icon: "repeat") { presentation.wrappedValue.dismiss(); RiderFlow.shared.order(rideTrip(r)) }
                    }.padding(16)
                }
            }.sheetBar("Votre course") { presentation.wrappedValue.dismiss() }
        }
        .preferredColorScheme(.dark)
        .task { await load() }
        .sheet(isPresented: $receipt) { ReceiptView(ride: r) }
        .sheet(isPresented: $help) { NavigationView { HelpDeskView(about: "\(shortAddress(r.o("dropoff").s("address"))), \(webFormatIso(rideAt(r), "d MMMM"))") } }
        .alert(isPresented: $replace) {
            Alert(title: Text("Remplacer votre chauffeur favori ?"), message: Text("\(r.o("driver").s("name")) prendra sa place."), primaryButton: .default(Text("Remplacer")) { add(r.o("driver").s("id"), true) }, secondaryButton: .cancel(Text("Annuler")))
        }
    }

    private func summary(_ r: JSON) -> some View {
        let done = r.s("status") == "completed"
        return VStack(spacing: 0) {
            RideThumb(ride: r).frame(height: 150)
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(upperFirst(webFormatIso(rideAt(r), "EEEE d MMMM"))).font(.system(size: 13)).foregroundColor(Theme.muted)
                    Text(ridePrice(r)).font(.system(size: 18, weight: .bold)).foregroundColor(.white)
                }
                Spacer()
                Text(done ? "Terminée" : "Annulée").font(.system(size: 13.5, weight: .semibold)).foregroundColor(done ? Theme.ok : Theme.danger)
            }.padding(15)
        }
        .background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 20)).overlay(RoundedRectangle(cornerRadius: 20).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }

    private func leg(_ name: String, _ address: String, _ at: String) -> some View {
        HStack(alignment: .center, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(name).font(.system(size: 13)).foregroundColor(Theme.muted)
                Text(address).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white)
            }
            Spacer()
            Text(webFormatIso(at, "HH:mm")).font(.system(size: 13)).foregroundColor(Theme.muted)
        }.padding(.vertical, 11)
    }

    private func driver(_ r: JSON) -> some View {
        let d = r.o("driver"), id = d.s("id")
        let mine = !id.isEmpty && id == favoriteId
        let note = r.o("rating").i("byRider")
        let car = [d.o("vehicle").s("make"), d.o("vehicle").s("model")].filter { !$0.isEmpty }.joined(separator: " ")
        return RPBox {
            HStack(spacing: 12) {
                WebAvatar(name: d.s("name"), url: d.s("avatar"), size: 44)
                RPText(title: d.s("name", "Chauffeur"), detail: [car, note > 0 ? "votre note \(note) ★" : ""].filter { !$0.isEmpty }.joined(separator: " · "))
                if r.s("status") == "completed" && (mine || addable.contains(id)) {
                    RPRound(icon: mine ? "heart.fill" : "heart", label: mine ? "Votre chauffeur favori" : "Ajouter en favori") {
                        if mine { return }
                        if favoriteId.isEmpty { add(id, false) } else { replace = true }
                    }
                }
            }.padding(.vertical, 10)
        }
    }

    private func load() async {
        if let res = try? await NativeAPI.shared.call("GET", "/rides/\(ride.s("id"))"), res.has("ride") { full = res.o("ride") }
        if let mine = try? await NativeAPI.shared.call("GET", "/riders/me/favorite") { favoriteId = mine.o("driver").s("id") }
        if let recent = try? await NativeAPI.shared.call("GET", "/riders/me/recent-drivers") { addable = recent.a("drivers").map { $0.s("id") } }
    }

    private func add(_ id: String, _ replacing: Bool) {
        error = ""
        Task {
            do {
                var body: JSON = ["driverId": id, "confirmReplacement": replacing]
                if replacing { body["expectedDriverId"] = favoriteId }
                _ = try await NativeAPI.shared.call("POST", "/riders/me/favorite", body: body)
                favoriteId = id
            } catch { self.error = error.localizedDescription }
        }
    }
}

// MARK: - Reçu dans l'app

struct ReceiptView: View {
    let ride: JSON
    @Environment(\.presentationMode) private var presentation
    @State private var invoice = ""
    @State private var asking = false
    @State private var error = ""

    private var method: String {
        let p = ride.o("payment")
        let name = p.s("method") == "cash" ? "Espèces" : p.s("method") == "card" ? "Carte bancaire" : "Solde"
        return p.s("last4").isEmpty ? name : "\(name) •••• \(p.s("last4"))"
    }
    private var lines: [(String, Double)] {
        let f = ride.o("fare")
        guard ride.s("status") == "completed" else { return [("Frais d’annulation", f.d("cancellationFee"))] }
        let all: [(String, Double)] = [
            ("Prise en charge", f.d("baseFare")), ("Distance", f.d("distanceFare")), ("Durée", f.d("timeFare")), ("Prix minimum", f.d("minimumFareSupplement")),
            ("Supplément", f.d("supplement")), ("Majoration", f.d("surgeFare")), ("Frais de réservation", f.d("bookingFee")), ("Complément chauffeur", f.d("driverFloorSupplement")),
            ("Attente à la prise en charge", f.o("pickupWaiting").d("amount")), ("Remise", -f.d("discount")),
        ]
        return all.filter { $0.1 != 0 }
    }

    var body: some View {
        NavigationView {
            ZStack {
                Theme.bg.ignoresSafeArea()
                ScrollView {
                    VStack(alignment: .leading, spacing: 11) {
                        ReceiptPage(ride: ride, method: method, lines: lines)
                        RPButton(title: "Enregistrer ou partager en PDF", icon: "square.and.arrow.up") { share() }
                        RPButton(title: invoice.isEmpty ? "Demander une facture" : "Demande transmise", icon: "doc.text", white: false, busy: asking) { ask() }.disabled(!invoice.isEmpty)
                        if !invoice.isEmpty { Text(invoice).font(.system(size: 13.5)).foregroundColor(Theme.ok) }
                        ErrorText(message: error)
                    }.padding(16)
                }
            }.sheetBar("Reçu") { presentation.wrappedValue.dismiss() }
        }.preferredColorScheme(.dark)
    }

    private func ask() {
        asking = true; error = ""
        Task {
            do { invoice = try await NativeAPI.shared.call("POST", "/rides/\(ride.s("id"))/invoice", body: [:]).s("message", "Votre demande a été transmise à l’assistance.") }
            catch { self.error = error.localizedDescription }
            asking = false
        }
    }

    /// Reçu imprimé noir sur blanc, au format A4.
    private func share() {
        let page = CGRect(x: 0, y: 0, width: 595, height: 842)
        let data = UIGraphicsPDFRenderer(bounds: page).pdfData { ctx in
            ctx.beginPage()
            var y: CGFloat = 56
            func write(_ text: String, _ size: CGFloat, _ weight: UIFont.Weight = .regular, _ color: UIColor = .black) {
                let attributes: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: size, weight: weight), .foregroundColor: color]
                let box = CGRect(x: 56, y: y, width: 483, height: 400)
                let height = (text as NSString).boundingRect(with: box.size, options: .usesLineFragmentOrigin, attributes: attributes, context: nil).height
                (text as NSString).draw(with: box, options: .usesLineFragmentOrigin, attributes: attributes, context: nil)
                y += height + 8
            }
            write("StrasDrive", 24, .bold)
            write("Reçu de course", 15, .semibold)
            write(upperFirst(webFormatIso(rideAt(ride), "EEEE d MMMM yyyy, HH:mm")), 12, .regular, .darkGray)
            y += 14
            write("Départ : \(ride.o("pickup").s("address"))", 12)
            write("Arrivée : \(ride.o("dropoff").s("address"))", 12)
            if !ride.o("driver").s("name").isEmpty { write("Chauffeur : \(ride.o("driver").s("name"))", 12) }
            y += 14
            for (name, value) in lines { write("\(name) : \(euro(value))", 12) }
            y += 6
            write("Total : \(ridePrice(ride))", 18, .bold)
            write("Paiement : \(method)", 12)
            y += 14
            write("Référence : \(ride.s("id"))", 10, .regular, .darkGray)
            write("Ce reçu n’est pas une facture.", 10, .regular, .darkGray)
        }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("strasdrive-recu-\(ride.s("id").prefix(8)).pdf")
        do { try data.write(to: url); presentShare([url]) } catch { self.error = "Le PDF n’a pas pu être préparé. Réessayez." }
    }
}

private struct ReceiptPage: View {
    let ride: JSON
    let method: String
    let lines: [(String, Double)]
    var body: some View {
        VStack(alignment: .leading, spacing: 11) {
            VStack(alignment: .leading, spacing: 3) {
                Text(upperFirst(rideDay(ride))).font(.system(size: 13.5)).foregroundColor(Theme.muted)
                Text(ridePrice(ride)).font(.system(size: 40, weight: .bold)).foregroundColor(.white)
                Text(ride.o("driver").s("name").isEmpty ? method : "\(method) · avec \(ride.o("driver").s("name"))").font(.system(size: 13.5)).foregroundColor(Theme.muted)
            }
            RPBox {
                address("Départ", ride.o("pickup").s("address"))
                RPLine()
                address("Arrivée", ride.o("dropoff").s("address"))
            }
            RPBox {
                ForEach(Array(lines.enumerated()), id: \.offset) { i, line in
                    if i > 0 { RPLine() }
                    HStack { Text(line.0).foregroundColor(.white); Spacer(); Text(euro(line.1)).fontWeight(.bold).foregroundColor(.white) }.font(.system(size: 15)).padding(.vertical, 11)
                }
            }
        }
    }
    private func address(_ name: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(name).font(.system(size: 13)).foregroundColor(Theme.muted)
            Text(text).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white)
        }.padding(.vertical, 11)
    }
}

// MARK: - Portefeuille du client : cartes et paiements

struct RiderWalletView: View {
    @State private var cards: [JSON] = []
    @State private var payments: JSON = [:]
    @State private var loading = true
    @State private var error = ""
    @State private var form: PayForm?
    @State private var edit: IdentifiedJSON?

    var body: some View {
        Screen("Portefeuille") {
            if loading { ProgressView().frame(maxWidth: .infinity) }
            ErrorText(message: error)
            if payments.d("remaining") > 0 {
                Label("Il vous reste \(euro(payments.d("remaining"))). Choisissez « Solde » en commandant.", systemImage: "wallet.pass").font(.system(size: 14)).foregroundColor(Theme.ok)
            }
            if !loading && cards.isEmpty {
                RPHero(icon: "creditcard", title: "Ajoutez votre carte", text: "Payez vos courses sans y penser.", filled: true) { RPButton(title: "Ajouter une carte", icon: "plus") { add() } }
                Label("Paiement sécurisé par Stripe. StrasDrive ne voit jamais votre numéro de carte.", systemImage: "lock").font(.system(size: 13.5)).foregroundColor(Theme.muted)
                RPTitle(text: "Vous pouvez aussi payer")
                RPBox { HStack(spacing: 12) { RPIcon(icon: "banknote"); RPText(title: "En espèces", detail: "Directement au chauffeur") }.padding(.vertical, 10) }
            } else if !cards.isEmpty {
                RPTitle(text: "Mes cartes")
                RPBox {
                    ForEach(Array(cards.enumerated()), id: \.offset) { _, card in cardRow(card); RPLine() }
                    RPLink(icon: "plus", title: "Ajouter une carte") { add() }
                }
            }
            if !payments.a("items").isEmpty { history }
        }
        .task { await load() }
        .sheet(item: $form) { f in PaySheet(form: f) { card in save(card) } }
        .confirmationDialog(edit.map { RiderCards.label($0.json) } ?? "", isPresented: Binding(get: { edit != nil }, set: { if !$0 { edit = nil } }), titleVisibility: .visible) {
            if let card = edit?.json {
                if !card.b("is_default") { Button("En faire la carte principale") { act("/rider/cards/default", card.s("id")) } }
                Button("Supprimer cette carte", role: .destructive) { act("/rider/cards/delete", card.s("id")) }
            }
            Button("Annuler", role: .cancel) {}
        }
    }

    private func cardRow(_ card: JSON) -> some View {
        let main = card.b("is_default")
        return Button { edit = IdentifiedJSON(json: card) } label: {
            HStack(spacing: 12) {
                RPIcon(icon: "creditcard")
                RPText(title: RiderCards.label(card), detail: main ? "Carte principale" : "Expire en \(String(format: "%02d", card.i("exp_month")))/\(card.i("exp_year") % 100)")
                Image(systemName: main ? "checkmark" : "chevron.right").font(.system(size: main ? 16 : 13, weight: .semibold)).foregroundColor(main ? .white : Theme.muted)
            }.frame(minHeight: 64).contentShape(Rectangle())
        }.buttonStyle(TapStyle())
    }

    private var history: some View {
        let items = payments.a("items")
        return VStack(alignment: .leading, spacing: 10) {
            RPTitle(text: upperFirst(payments.s("month")), side: "\(euro(payments.d("monthTotal"))) de courses")
            RPBox {
                ForEach(Array(items.enumerated()), id: \.offset) { i, item in
                    if i > 0 { RPLine() }
                    let back = item.s("kind") == "refund"
                    HStack(spacing: 12) {
                        RPIcon(icon: back ? "arrow.uturn.backward" : "car")
                        RPText(title: shortAddress(item.s("title")), detail: "\(webFormatIso(item.s("at"), "d MMMM")) · \(item.s("method"))")
                        Text((back ? "+" : "") + euro(item.d("amount"))).font(.system(size: 15.5, weight: .bold)).foregroundColor(back ? Theme.ok : .white)
                    }.padding(.vertical, 10)
                }
            }
        }
    }

    private func load() async {
        do { cards = try await NativeAPI.shared.call("GET", "/rider/cards").a("cards"); error = "" } catch { self.error = error.localizedDescription }
        if let res = try? await NativeAPI.shared.call("GET", "/riders/me/payments") { payments = res }
        loading = false
    }
    private func add() { error = ""; Task { do { form = try await RiderCards.form() } catch { self.error = error.localizedDescription } } }
    private func save(_ card: String) { Task { do { try await RiderCards.save(card) } catch { self.error = error.localizedDescription }; await load() } }
    private func act(_ path: String, _ id: String) { Task { do { _ = try await NativeAPI.shared.call("POST", path, body: ["cardId": id]) } catch { self.error = error.localizedDescription }; await load() } }
}

// MARK: - Solde à régulariser

struct DebtsView: View {
    @State private var view: JSON = [:]
    @State private var loading = true
    @State private var error = ""
    @State private var form: PayForm?
    @State private var paying = false
    @State private var contest = false

    var body: some View {
        let debts = view.a("debts")
        let due = debts.filter { $0.d("dueCents") > 0 }
        let paid = debts.filter { $0.s("status") == "settled" }
        return Screen("Solde à régulariser") {
            if loading { ProgressView().frame(maxWidth: .infinity) }
            if !loading && error.isEmpty && due.isEmpty {
                RPHero(icon: "checkmark", title: "Tout est réglé", text: "Vous n’avez rien à payer.", filled: true) { RPButton(title: "Commander une course") { RiderFlow.shared.order(nil) } }
            }
            if !due.isEmpty {
                steps(due)
                RPBox { RPLink(icon: "questionmark.circle", title: "Ce montant me paraît faux", square: false) { contest = true } }
            }
            ErrorText(message: error)
            if !paid.isEmpty {
                RPTitle(text: "Déjà réglé")
                RPBox {
                    ForEach(Array(paid.enumerated()), id: \.offset) { i, d in
                        if i > 0 { RPLine() }
                        HStack(spacing: 12) {
                            RPIcon(icon: "checkmark")
                            RPText(title: reason(d), detail: d.s("settledAt").isEmpty ? "Payé" : "Payé le \(webFormatIso(d.s("settledAt"), "d MMMM"))")
                            Text(euro(d.d("repaidCents") / 100)).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white)
                        }.padding(.vertical, 10)
                    }
                }
            }
        }
        .sheet(item: $form) { f in PaySheet(form: f) { _ in finish(f.session) } }
        .sheet(isPresented: $contest) { NavigationView { HelpDeskView(topic: "Un paiement", about: due.first.map { reason($0) } ?? "", draft: "Ce montant me paraît faux : ") } }
        .onAppear { load() }
    }

    private func reason(_ d: JSON) -> String { d.s("label", "Frais").replacingOccurrences(of: " impayés", with: "") }

    private func steps(_ due: [JSON]) -> some View {
        let total = due.reduce(0.0) { $0 + $1.d("dueCents") } / 100
        return RPPanel {
            Text("Reste à payer").font(.system(size: 13)).foregroundColor(Theme.muted)
            Text(euro(total)).font(.system(size: 40, weight: .bold)).foregroundColor(.white).padding(.bottom, 6)
            ForEach(Array(due.enumerated()), id: \.offset) { _, d in
                RPStep(mark: "✓", tint: Theme.ok, title: "Course du \(webFormatIso(d.s("createdAt"), "d MMMM"))", detail: detail(d))
                RPStep(mark: "!", tint: Theme.danger, title: "Paiement non passé", detail: "Ce montant n’a pas pu être prélevé")
            }
            RPStep(mark: "3", title: "Régler le montant", detail: "Puis vous pouvez commander de nouveau")
            RPButton(title: "Payer \(euro(total))", busy: paying) { pay() }.padding(.top, 6)
        }
    }

    private func detail(_ d: JSON) -> String {
        var text = "\(reason(d)) : \(euro(d.d("advancedCents") / 100))"
        if d.d("feeCents") > 0 { text += " · frais de régularisation : \(euro(d.d("feeCents") / 100))" }
        if d.d("repaidCents") > 0 { text += " · déjà payé : \(euro(d.d("repaidCents") / 100))" }
        return text
    }

    private func load() {
        Task {
            do { view = try await NativeAPI.shared.call("GET", "/riders/me/debts"); error = "" }
            catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func pay() {
        paying = true; error = ""
        Task {
            do {
                let res = try await NativeAPI.shared.call("POST", "/riders/me/debts/checkout", body: ["inApp": true, "origin": "https://strasdrive.fr"])
                form = try PayForm(title: "Solde à régulariser", button: "Payer \(euro(res.d("amountCents") / 100))", type: "checkout", from: res)
            } catch { self.error = error.localizedDescription }
            paying = false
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

/// Page « Assistance » du menu.
struct SupportView: View { var body: some View { HelpDeskView() } }

/// Choisir son problème, la course concernée, puis écrire. Avec « about » ou « topic », la demande s'ouvre directement.
struct HelpDeskView: View {
    var topic: String = ""
    var about: String = ""
    var draft: String = ""
    @Environment(\.presentationMode) private var presentation
    @State private var rows: [JSON] = []
    @State private var rides: [JSON] = []
    @State private var loading = true
    @State private var step = Step.home
    @State private var subject = ""
    @State private var rideText = ""
    @State private var openId = ""
    @State private var text = ""
    @State private var sending = false
    @State private var error = ""
    @State private var ready = false
    private enum Step { case home, ride, write, thread }
    private let topics = [("Une course", "Trajet, chauffeur", "car"), ("Un paiement", "Prix, reçu, carte", "creditcard"), ("Objet oublié", "Dans la voiture", "bag"), ("Mon compte", "Profil, connexion", "person")]

    var body: some View {
        Screen(step == .home ? "Assistance" : step == .thread ? "Votre demande" : subject, onClose: { close() }) {
            switch step {
            case .home: home
            case .ride: chooseRide
            case .write: write
            case .thread: thread
            }
            ErrorText(message: error)
        }
        .task {
            if !ready {
                ready = true
                if !topic.isEmpty || !about.isEmpty { subject = topic.isEmpty ? "Une course" : topic; rideText = about; text = draft; step = .write }
            }
            await load()
        }
        // Réponse de l'assistance : la conversation ouverte se met à jour toute seule.
        .task(id: openId) {
            while !Task.isCancelled && !openId.isEmpty {
                try? await Task.sleep(nanoseconds: 15_000_000_000)
                if !Task.isCancelled { await load() }
            }
        }
    }

    private func close() {
        let direct = !topic.isEmpty || !about.isEmpty
        if step == .home || (direct && step == .write) { presentation.wrappedValue.dismiss(); return }
        step = .home; openId = ""; text = ""; error = ""; rideText = ""
    }

    private func rideLabel(_ ride: JSON) -> String { "\(shortAddress(ride.o("dropoff").s("address"))), \(webFormatIso(rideAt(ride), "d MMMM"))" }

    @ViewBuilder private var home: some View {
        if let last = rides.first {
            Button { subject = "Une course"; rideText = rideLabel(last); step = .write } label: {
                HStack(spacing: 13) {
                    RPDate(iso: rideAt(last))
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Un souci avec cette course ?").font(.system(size: 13)).foregroundColor(Theme.muted)
                        Text("\(shortAddress(last.o("dropoff").s("address"))) · \(ridePrice(last))").font(.system(size: 16, weight: .bold)).foregroundColor(.white).lineLimit(1)
                    }
                    Spacer()
                    Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundColor(Theme.muted)
                }
                .padding(13).background(RoundedRectangle(cornerRadius: 18).fill(Color(sd: 0x1A1A1D)))
                .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
            }.buttonStyle(TapStyle())
        }
        RPTitle(text: "Comment peut-on vous aider ?")
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
            ForEach(topics, id: \.0) { item in tile(item) }
        }
        RPTitle(text: "Mes messages")
        RPBox {
            if loading && rows.isEmpty { RPEmpty(text: "Chargement…") }
            else if rows.isEmpty { RPEmpty(text: "Aucun message pour le moment.") }
            ForEach(Array(rows.enumerated()), id: \.offset) { i, row in
                if i > 0 { RPLine() }
                threadRow(row)
            }
        }
        Text("Pour une urgence, appelez le 17, le 15 ou le 112.").font(.system(size: 13.5)).foregroundColor(Theme.muted)
    }

    private func tile(_ item: (String, String, String)) -> some View {
        Button {
            subject = item.0; rideText = ""; text = ""
            step = item.0 != "Mon compte" && !rides.isEmpty ? .ride : .write
        } label: {
            VStack(alignment: .leading, spacing: 0) {
                Image(systemName: item.2).font(.system(size: 22)).foregroundColor(.white)
                Spacer(minLength: 14)
                Text(item.0).font(.system(size: 16, weight: .bold)).foregroundColor(.white)
                Text(item.1).font(.system(size: 13)).foregroundColor(Theme.muted).lineLimit(1)
            }
            .padding(15).frame(maxWidth: .infinity, minHeight: 104, alignment: .leading)
            .background(LinearGradient(colors: [Color(sd: 0x1F1F23), Color(sd: 0x141416)], startPoint: .topLeading, endPoint: .bottomTrailing))
            .clipShape(RoundedRectangle(cornerRadius: 20)).overlay(RoundedRectangle(cornerRadius: 20).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
        }.buttonStyle(TapStyle())
    }

    private func threadRow(_ row: JSON) -> some View {
        let last = row.a("messages").last ?? [:]
        let answered = last.s("from") == "admin", closed = row.s("status") == "resolved"
        return Button { openId = row.s("id"); text = ""; step = .thread } label: {
            HStack(spacing: 12) {
                RPIcon(icon: "bubble.left")
                RPText(title: row.s("subject", "Demande"), detail: "\(answered ? "Assistance" : "Vous") : \(last.s("text"))")
                Text(closed ? "Terminé" : answered ? "Répondu" : "En attente").font(.system(size: 13, weight: .semibold)).foregroundColor(closed ? Theme.muted : answered ? Theme.ok : Theme.warning)
            }.padding(.vertical, 10).contentShape(Rectangle())
        }.buttonStyle(TapStyle())
    }

    @ViewBuilder private var chooseRide: some View {
        RPTitle(text: "Quelle course ?")
        RPBox {
            ForEach(Array(rides.prefix(10).enumerated()), id: \.offset) { _, ride in
                Button { rideText = rideLabel(ride); step = .write } label: {
                    HStack(spacing: 12) {
                        RPDate(iso: rideAt(ride))
                        RPText(title: "\(shortAddress(ride.o("dropoff").s("address"))) · \(ridePrice(ride))", detail: webFormatIso(rideAt(ride), "HH:mm") + (ride.o("driver").s("name").isEmpty ? "" : " · avec \(ride.o("driver").s("name"))"))
                    }.padding(.vertical, 9).contentShape(Rectangle())
                }.buttonStyle(TapStyle())
                RPLine()
            }
            RPLink(icon: "ellipsis", title: "Une autre course, ou aucune", square: false) { rideText = ""; step = .write }
        }
    }

    @ViewBuilder private var write: some View {
        if !rideText.isEmpty { Label(rideText, systemImage: "car").font(.system(size: 14)).foregroundColor(Theme.muted) }
        bubble(subject == "Objet oublié" ? "Décrivez l’objet et l’endroit où vous étiez assis. Nous demandons à votre chauffeur." : "Expliquez-nous ce qui s’est passé. Nous vous répondons ici.", "Assistance StrasDrive", mine: false)
        composer
    }

    @ViewBuilder private var thread: some View {
        let row = rows.first { $0.s("id") == openId } ?? [:]
        Text(row.s("subject")).font(.system(size: 15, weight: .semibold)).foregroundColor(Theme.muted)
        ForEach(Array(row.a("messages").enumerated()), id: \.offset) { _, m in
            let admin = m.s("from") == "admin"
            bubble(m.s("text"), (admin ? "Assistance · " : "") + webFormatIso(m.s("createdAt"), "d MMM, HH:mm"), mine: !admin)
        }
        composer
    }

    private func bubble(_ text: String, _ note: String, mine: Bool) -> some View {
        HStack {
            if mine { Spacer(minLength: 50) }
            VStack(alignment: .leading, spacing: 3) {
                Text(text).font(.system(size: 15.5)).foregroundColor(mine ? .black : .white)
                Text(note).font(.system(size: 11.5)).foregroundColor(mine ? Color(sd: 0x55585F) : Theme.muted)
            }
            .padding(.horizontal, 15).padding(.vertical, 11).background(RoundedRectangle(cornerRadius: 20).fill(mine ? Color.white : Color(sd: 0x1F1F23)))
            if !mine { Spacer(minLength: 50) }
        }
    }

    private var composer: some View {
        let empty = text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return HStack(alignment: .bottom, spacing: 9) {
            ZStack(alignment: .topLeading) {
                if text.isEmpty { Text("Votre message").foregroundColor(Theme.muted).padding(.top, 11).padding(.leading, 6) }
                DarkEditor(text: $text).frame(minHeight: 44, maxHeight: 130)
            }.font(.system(size: 16)).padding(.leading, 8)
            RPRound(icon: "arrow.up", white: true, label: "Envoyer") { send() }.disabled(empty || sending).opacity(empty || sending ? 0.5 : 1)
        }
        .padding(6).background(RoundedRectangle(cornerRadius: 26).fill(Theme.card)).overlay(RoundedRectangle(cornerRadius: 26).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }

    private func load() async {
        do {
            let res = try await NativeAPI.shared.call("GET", "/users/me/support?page=0")
            rows = res.a("requests").isEmpty ? res.a("threads") : res.a("requests")
        } catch { self.error = error.localizedDescription }
        loading = false
        if rides.isEmpty, let res = try? await NativeAPI.shared.call("GET", "/rides?view=rider&limit=10") {
            rides = res.a("rides").filter { ["completed", "cancelled"].contains($0.s("status")) }
        }
    }

    private func send() {
        let message = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !message.isEmpty, !sending else { return }
        var body: JSON = ["text": message]
        if step == .thread { body["id"] = openId } else { body["subject"] = rideText.isEmpty ? subject : "\(subject) — \(rideText)" }
        sending = true; error = ""
        Task {
            do {
                let res = try await NativeAPI.shared.call("POST", "/users/me/support", body: body)
                text = ""
                await load()
                if !res.o("thread").s("id").isEmpty { openId = res.o("thread").s("id"); step = .thread }
            } catch { self.error = error.localizedDescription }
            sending = false
        }
    }
}

/// Zone de texte sur fond noir : UITextView n'a pas de fond transparent avant iOS 16 avec TextEditor.
struct DarkEditor: UIViewRepresentable {
    @Binding var text: String
    func makeUIView(context: Context) -> UITextView {
        let view = UITextView()
        view.backgroundColor = .clear; view.textColor = .white; view.tintColor = .white
        view.font = .systemFont(ofSize: 16); view.keyboardAppearance = .dark
        view.delegate = context.coordinator
        return view
    }
    func updateUIView(_ view: UITextView, context: Context) { if view.text != text { view.text = text } }
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    final class Coordinator: NSObject, UITextViewDelegate {
        private let parent: DarkEditor
        init(_ parent: DarkEditor) { self.parent = parent }
        func textViewDidChange(_ view: UITextView) { parent.text = view.text }
    }
}

// MARK: - Mes données

struct PrivacyView: View {
    @EnvironmentObject var session: Session
    @Environment(\.scenePhase) private var phase
    @State private var states: [String: Int] = [:] // 0 à demander, 1 autorisé, 2 refusé
    @State private var push: String?
    @State private var closing = false
    @State private var exporting = false
    @State private var saved = false
    @State private var error = ""

    var body: some View {
        Screen("Mes données") {
            RPTitle(text: "Autorisations")
            HStack(spacing: 9) {
                permission("location", "Position", "location")
                permission("notifications", "Notifications", "bell")
                permission("camera", "Appareil photo", "camera")
            }
            RPTitle(text: "Ce que nous gardons")
            RPBox {
                RPLink(icon: "person", title: "Mon profil", detail: "Nom, téléphone, e-mail") { push = "account" }
                RPLine()
                RPLink(icon: "car", title: "Mes courses", detail: "Trajets, dates et prix") { push = "rides" }
                RPLine()
                RPLink(icon: "creditcard", title: "Mes paiements", detail: "Jamais votre numéro de carte") { push = "wallet" }
                RPLine()
                RPLink(icon: "bubble.left", title: "Mes messages", detail: "Chauffeurs et assistance") { push = "support" }
            }
            RPTitle(text: "Ce que vous pouvez faire")
            RPBox {
                RPLink(icon: "doc.text", title: "Politique de confidentialité", detail: "Ce que nous en faisons") { AppPage.open("https://strasdrive.fr/privacy") }
                RPLine()
                RPLink(icon: "square.and.arrow.down", title: "Télécharger mes données", detail: exporting ? "Préparation du fichier…" : "Un fichier à garder") { exportData() }.disabled(exporting)
                RPLine()
                RPLink(icon: "trash", title: "Supprimer mon compte", detail: "Définitif", danger: true) { closing = true }
            }
            ErrorText(message: error)
        }
        .background(links)
        .onAppear { refresh() }
        .onChange(of: phase) { if $0 == .active { refresh() } }
        .sheet(isPresented: $closing) { CloseAccountView(saved: $saved, exportData: exportData, exporting: exporting).environmentObject(session) }
    }

    private var links: some View {
        ZStack {
            NavigationLink(destination: RiderAccountView(), tag: "account", selection: $push) { EmptyView() }
            NavigationLink(destination: RiderRidesView(), tag: "rides", selection: $push) { EmptyView() }
            NavigationLink(destination: RiderWalletView(), tag: "wallet", selection: $push) { EmptyView() }
            NavigationLink(destination: SupportView(), tag: "support", selection: $push) { EmptyView() }
        }.hidden()
    }

    private func permission(_ key: String, _ name: String, _ icon: String) -> some View {
        let state = states[key] ?? 0
        return Button { ask(key, state) } label: {
            VStack(spacing: 6) {
                Image(systemName: icon).font(.system(size: 20)).foregroundColor(.white).frame(height: 24)
                Text(name).font(.system(size: 13, weight: .bold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.75)
                Text(state == 1 ? "Autorisé" : state == 2 ? "Refusé" : "À demander").font(.system(size: 13)).foregroundColor(state == 1 ? Theme.ok : Theme.muted)
            }
            .padding(.vertical, 13).padding(.horizontal, 4).frame(maxWidth: .infinity)
            .background(RoundedRectangle(cornerRadius: 18).fill(Color(sd: 0x1A1A1D))).overlay(RoundedRectangle(cornerRadius: 18).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
        }.buttonStyle(TapStyle())
    }

    private func refresh() {
        let place = CLLocationManager().authorizationStatus
        states["location"] = place == .notDetermined ? 0 : (place == .denied || place == .restricted ? 2 : 1)
        let camera = AVCaptureDevice.authorizationStatus(for: .video)
        states["camera"] = camera == .notDetermined ? 0 : (camera == .authorized ? 1 : 2)
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let status = settings.authorizationStatus
            let value = status == .notDetermined ? 0 : (status == .denied ? 2 : 1)
            DispatchQueue.main.async { states["notifications"] = value }
        }
    }

    /// Première fois : la demande d'iOS. Ensuite, seul l'écran Réglages permet de changer.
    private func ask(_ key: String, _ state: Int) {
        guard state == 0 else {
            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
            return
        }
        switch key {
        case "location": NativeLocation.shared.start(background: false)
        case "camera": AVCaptureDevice.requestAccess(for: .video) { _ in DispatchQueue.main.async { refresh() } }
        default: UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in DispatchQueue.main.async { refresh() } }
        }
    }

    private func exportData() {
        exporting = true; error = ""
        Task {
            do {
                var result: JSON = [:]
                let keys = ["rides", "walletTransactions", "supportRequests"]
                var collections: [String: [Any]] = [:]
                var seen: [String: Set<String>] = [:]
                for key in keys { collections[key] = []; seen[key] = [] }
                var page = 0
                while true {
                    var path = "/users/me/export?page=\(page)"
                    if let at = result["exportedAt"] as? String { path += "&until=" + (at.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? at) }
                    let data = try await NativeAPI.shared.call("GET", path)
                    if result.isEmpty { result = data }
                    for key in keys {
                        for row in data.a(key) {
                            let id = row.s("id")
                            if !id.isEmpty { if seen[key]?.contains(id) == true { continue }; seen[key]?.insert(id) }
                            collections[key]?.append(row)
                        }
                    }
                    if !data.o("pagination").b("hasMore") || page > 400 { break }
                    page += 1
                }
                for (k, v) in collections { result[k] = v }
                result.removeValue(forKey: "pagination")
                let file = try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys])
                let url = FileManager.default.temporaryDirectory.appendingPathComponent("strasdrive-mes-donnees.json")
                try file.write(to: url)
                saved = true
                presentShare([url])
            } catch { self.error = error.localizedDescription }
            exporting = false
        }
    }
}

/// Avant de supprimer : ce qui bloque, ce qui part, et une dernière chance de garder ses données.
struct CloseAccountView: View {
    @EnvironmentObject var session: Session
    @Environment(\.presentationMode) private var presentation
    @Binding var saved: Bool
    let exportData: () -> Void
    let exporting: Bool
    @State private var checked = false
    @State private var debt = false
    @State private var riding = false
    @State private var plans = 0
    @State private var confirm = false
    @State private var working = false
    @State private var error = ""

    var body: some View {
        NavigationView {
            ZStack {
                Theme.bg.ignoresSafeArea()
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        RPPanel {
                            Text("Avant de partir").font(.system(size: 18, weight: .bold)).foregroundColor(.white).padding(.bottom, 4)
                            if checked { checks } else { RPEmpty(text: "Vérification…") }
                            if !saved { RPButton(title: "Télécharger mes données", icon: "square.and.arrow.down", white: false, busy: exporting) { exportData() }.padding(.top, 6) }
                        }
                        RPTitle(text: "Ce qui sera supprimé")
                        RPBox {
                            Text("Profil, photo, cartes, favori et messages").font(.system(size: 15)).foregroundColor(.white).padding(.vertical, 14)
                            RPLine()
                            Text("Si vous avez déjà payé une course, le montant et la date restent dans nos comptes, sans votre nom.").font(.system(size: 15)).foregroundColor(.white).padding(.vertical, 14)
                        }
                        ErrorText(message: error)
                        Button { confirm = true } label: { if working { ProgressView().tint(.white) } else { Text("Supprimer mon compte") } }
                            .buttonStyle(GoldButtonStyle(filled: true, danger: true)).disabled(blocked).opacity(blocked ? 0.5 : 1)
                        Button { presentation.wrappedValue.dismiss() } label: { Text("Garder mon compte").font(.system(size: 15.5, weight: .semibold)).foregroundColor(Theme.muted).frame(maxWidth: .infinity, minHeight: 44) }.buttonStyle(TapStyle())
                    }.padding(16)
                }
            }.sheetBar("Supprimer mon compte") { presentation.wrappedValue.dismiss() }
        }
        .preferredColorScheme(.dark)
        .task { await check() }
        .alert(isPresented: $confirm) {
            Alert(title: Text("Supprimer le compte ?"), message: Text("C’est définitif."), primaryButton: .destructive(Text("Supprimer")) { delete() }, secondaryButton: .cancel(Text("Garder")))
        }
    }

    private var blocked: Bool { !checked || debt || riding || working }

    private var checks: some View {
        VStack(alignment: .leading, spacing: 0) {
            RPStep(mark: debt ? "!" : "✓", tint: debt ? Theme.danger : Theme.ok, title: debt ? "Un montant reste à payer" : "Rien à payer", detail: debt ? "Réglez-le avant de supprimer le compte" : "Votre solde est réglé")
            RPStep(mark: riding ? "!" : "✓", tint: riding ? Theme.danger : Theme.ok, title: riding ? "Une course est en cours" : "Aucune course en cours", detail: plans == 0 ? "Et aucune réservation à venir" : plans == 1 ? "1 réservation sera annulée" : "\(plans) réservations seront annulées")
            RPStep(mark: saved ? "✓" : "!", tint: saved ? Theme.ok : Theme.danger, title: saved ? "Données téléchargées" : "Données non téléchargées", detail: saved ? "Le fichier est prêt" : "Vous ne pourrez plus les récupérer")
        }
    }

    private func check() async {
        if let res = try? await NativeAPI.shared.call("GET", "/riders/me/debts") { debt = res.a("debts").contains { $0.d("dueCents") > 0 } }
        if let res = try? await NativeAPI.shared.call("GET", "/rides/active?view=rider") { riding = res.has("ride") }
        if let res = try? await NativeAPI.shared.call("GET", "/riders/me/scheduled-requests") { plans = res.a("requests").filter { $0.s("kind") == "transport" }.count }
        checked = true
    }

    private func delete() {
        working = true; error = ""
        Task {
            do {
                _ = try await NativeAPI.shared.call("POST", "/users/me/deletion-request", body: [:])
                presentation.wrappedValue.dismiss()
                session.signOut()
            } catch { self.error = error.localizedDescription }
            working = false
        }
    }
}
