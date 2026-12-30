import SwiftUI
import ActivityKit
import CryptoKit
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

/// Un point rond : vert valide, orange bientôt fini, rouge à refaire, gris en vérification.
struct DPDot: View {
    let tone: String
    static func color(_ tone: String) -> Color { ["ok": Theme.ok, "warn": Theme.warning, "bad": Theme.danger][tone] ?? Color(sd: 0x6B6E76) }
    var body: some View { Circle().fill(Self.color(tone)).frame(width: 9, height: 9) }
}

/// Ligne de réglage : icône, nom, valeur à droite, point, flèche.
struct DPLink: View {
    let icon: String, title: String
    var value = ""
    var tint: Color = Theme.muted
    var dot: String? = nil
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: icon).font(.system(size: 17)).foregroundColor(.white).frame(width: 24)
                Text(title).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.8)
                Spacer(minLength: 6)
                Text(value).font(.system(size: 13.5)).foregroundColor(tint).lineLimit(1)
                if let dot = dot { DPDot(tone: dot) }
                Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundColor(Theme.muted)
            }.frame(minHeight: 54).contentShape(Rectangle())
        }.buttonStyle(TapStyle())
    }
}

struct DPNote: View {
    let text: String
    var body: some View { Text(text).font(.system(size: 13.5)).foregroundColor(Theme.muted).multilineTextAlignment(.center).frame(maxWidth: .infinity).fixedSize(horizontal: false, vertical: true) }
}

private struct DPFolds: View {
    let items: [(String, String)]
    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                if index > 0 { RPLine().padding(.horizontal, 14) }
                Fold(title: item.0, text: item.1)
            }
        }.background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 18)).overlay(RoundedRectangle(cornerRadius: 18).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }
}

/// Mêmes textes que src/lib/driver-help.js.
private let driverTopics: [(String, String, [(String, String)])] = [
    ("Mes gains", "wallet.pass", [
        ("Quand sont versés mes gains ?", "Chaque lundi, automatiquement et gratuitement, sur votre compte bancaire."),
        ("Puis-je être payé avant lundi ?", "Oui, à partir de 10 € : Menu, Portefeuille & Virements, « Sans attendre lundi ». Les frais s’affichent avant d’envoyer, et l’équipe valide la demande."),
        ("Où voir le détail d’une course ?", "Dans Revenus, touchez « Dernière course » : prix, commission et gain de chaque course."),
    ]),
    ("Les courses", "point.topleft.down.curvedto.point.bottomright.up", [
        ("Comment sont attribuées les courses ?", "Chaque course est proposée aux chauffeurs disponibles selon plusieurs critères, comme la distance jusqu'au client, la gamme du véhicule, leurs préférences et le partage des courses. Elle reste ouverte 15 secondes et le premier qui accepte la prend. Refuser ne vous pénalise jamais. Pour que chacun ait sa part, un chauffeur qui gagne nettement plus par heure en ligne que les autres peut laisser passer son tour. Si une attribution vous semble injuste, écrivez-nous : une personne la réexamine."),
        ("Où est ma feuille de route ?", "Dès qu’une course est acceptée et jusqu’à sa fin, touchez le bouton blanc avec un document, à gauche de la carte."),
        ("À quoi sert le Mode Destination ?", "Deux fois par jour, vous recevez les courses qui vont vers votre maison ou l’endroit choisi. Touchez l’épingle en haut à droite de l’accueil."),
    ]),
    ("Les espèces", "banknote", [
        ("Puis-je refuser les espèces ?", "Oui, à tout moment : touchez le billet en haut à droite de l’accueil, ou Menu, Préférences de course."),
        ("Comment est prise la commission ?", "Le client vous paie toute la course. La commission est retirée de votre solde, puis reprise sur vos courses payées par carte."),
    ]),
    ("Mes documents", "doc.text", [
        ("Combien de temps prend la vérification ?", "L’équipe vérifie chaque document à la main. Le point passe du gris au vert dès qu’il est validé."),
        ("Un document expire, que faire ?", "Il remonte dans « À faire » en haut de la page Documents, un mois avant la date. Touchez « Renouveler » et envoyez le nouveau."),
        ("Je change de voiture, que faire ?", "Menu, Véhicules, « Ajouter un véhicule ». Vous gardez l’actuelle pendant la vérification."),
    ]),
]

private let twoTiles = [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)]

/// « Assistance » : chercher ou toucher un sujet, sinon écrire à l'équipe.
struct DriverSupportView: View {
    var onClose: (() -> Void)? = nil
    @State private var query = ""
    @State private var topic: Int?
    @State private var write: TeamNote?
    @State private var idea = false

    private func plain(_ text: String) -> String { text.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "fr_FR")) }
    private var found: [(String, String)]? {
        let words = plain(query).split(separator: " ").map(String.init).filter { $0.count > 1 }
        guard !words.isEmpty else { return nil }
        return driverTopics.flatMap { $0.2 }.filter { item in let text = plain(item.0 + " " + item.1); return words.allSatisfy { text.contains($0) } }
    }

    var body: some View {
        ZStack {
            if let index = topic {
                Screen(driverTopics[index].0, onClose: { topic = nil }) {
                    DPFolds(items: driverTopics[index].2)
                    team
                }
            } else {
                Screen("Assistance", onClose: onClose) {
                    Text("Comment vous aider ?").font(.system(size: 21, weight: .bold)).foregroundColor(.white)
                    HStack(spacing: 11) {
                        Image(systemName: "magnifyingglass").font(.system(size: 17)).foregroundColor(Theme.muted)
                        ZStack(alignment: .leading) {
                            if query.isEmpty { Text("Chercher une réponse").font(.system(size: 16)).foregroundColor(Theme.muted).allowsHitTesting(false) }
                            TextField("", text: $query).font(.system(size: 16)).foregroundColor(.white).disableAutocorrection(true)
                        }
                    }.padding(.horizontal, 16).frame(minHeight: 50).background(Capsule().fill(Theme.card)).overlay(Capsule().stroke(Color(sd: 0x2F2F33), lineWidth: 1))
                    if let found = found {
                        if found.isEmpty { RPEmpty(text: "Rien trouvé. Écrivez-nous, on vous répond dans Inbox.") } else { DPFolds(items: found) }
                    } else {
                        LazyVGrid(columns: twoTiles, spacing: 10) {
                            ForEach(driverTopics.indices, id: \.self) { i in DPTile(icon: driverTopics[i].1, title: driverTopics[i].0) { topic = i } }
                        }
                    }
                    team
                }
            }
            if idea { FeedbackModal(kind: "idea") { idea = false } }
        }
        .sheet(item: $write) { WriteTeam(note: $0) }
        .navigationBarHidden(true)
    }

    @ViewBuilder private var team: some View {
        RPTitle(text: "Pas trouvé ?")
        RPBox {
            DPLink(icon: "bubble.left", title: "Écrire à l’équipe") { write = TeamNote(subject: "Autre demande", title: "Écrire à l’équipe") }
            RPLine()
            DPLink(icon: "lightbulb", title: "Proposer une idée") { idea = true }
            RPLine()
            DPLink(icon: "flag", title: "Signaler un problème") { write = TeamNote(subject: "Problème de GPS ou d’application", title: "Signaler un problème") }
        }
    }
}

/// « Sécurité » : on touche ce qui arrive ; les secours restent à un geste.
struct SafetyView: View {
    private struct Page { let title: String; var steps: [(String, String)] = []; var folds: [(String, String)] = []; var text = ""; var report = "Signaler un problème"; var subject = "Course et prise en charge" }
    @State private var page: Page?
    @State private var write: TeamNote?

    private static let accident = Page(title: "Accident", steps: [("Arrêtez-vous", "Feux de détresse, tout le monde à l’abri."), ("Un blessé ? Appelez le 112", "Ne le déplacez pas."), ("Remplissez un constat", "Prenez aussi des photos."), ("Prévenez votre assureur", "Puis signalez-nous l’accident.")])
    private static let angry = Page(title: "Client agressif", text: "Ne répondez pas à la provocation. Arrêtez-vous dans un endroit éclairé et fréquenté, puis demandez-lui de descendre. En cas de menace, sortez du véhicule si vous le pouvez et appelez le 17. Signalez-nous ensuite la course.")
    private static let lost = Page(title: "Objet oublié", text: "Gardez-le en lieu sûr et signalez-le-nous avec l’heure de la course : nous ferons le lien avec le client. N’utilisez jamais le téléphone ou les papiers trouvés.", report: "Signaler l’objet", subject: "Objet oublié")
    private static let tired = Page(title: "Fatigue", text: "Passez hors ligne et faites une pause. Sur un long trajet, arrêtez-vous au moins toutes les 2 heures. Une course refusée ne vous pénalise pas.")
    private static let habits = Page(title: "Les bons réflexes", folds: [
        ("Avant la course", "Vérifiez le prénom du client avant qu’il monte. Contrôlez les ceintures, les pneus et la propreté du véhicule. Réglez le GPS à l’arrêt."),
        ("Pendant la course", "Ceinture pour tous, téléphone sur son support, limitations respectées. Les enfants de moins de 10 ans voyagent à l’arrière, si possible dans un siège adapté à leur taille."),
        ("Après la course", "Déposez le client dans un endroit sûr, côté trottoir. Regardez la banquette arrière avant de repartir et terminez la course dans l’app."),
    ])
    private static let charter = Page(title: "Charte du chauffeur", folds: [
        ("Respect et accueil", "Aucune discrimination : origine, religion, handicap, genre ou destination. Un chien guide ou d’assistance est toujours accepté. Le numéro et l’adresse d’un client ne servent qu’à la course."),
        ("Tolérance zéro", "Alcool, stupéfiants, violence, harcèlement ou prêt de votre compte à une autre personne : votre compte peut être suspendu."),
        ("Règles VTC", "Réservation obligatoire avant chaque prise en charge : pas de maraude, même si on vous fait signe. Carte professionnelle, macaron, assurance et justificatif de réservation à présenter en cas de contrôle. Pendant la course, votre feuille de route s'ouvre avec le bouton blanc sur la carte."),
    ])

    var body: some View {
        ZStack {
            if let p = page { detail(p) } else { home }
        }
        .sheet(item: $write) { WriteTeam(note: $0) }
        .navigationBarHidden(true)
    }

    private var home: some View {
        Screen("Sécurité") {
            RPTitle(text: "Que se passe-t-il ?")
            LazyVGrid(columns: twoTiles, spacing: 10) {
                DPTile(icon: "car", title: "J’ai un accident") { page = Self.accident }
                DPTile(icon: "exclamationmark.shield", title: "Un client est agressif") { page = Self.angry }
                DPTile(icon: "shippingbox", title: "Un objet a été oublié") { page = Self.lost }
                DPTile(icon: "moon", title: "Je me sens fatigué") { page = Self.tired }
            }
            emergency
            HStack(spacing: 9) { number("15", "SAMU"); number("17", "Police"); number("18", "Pompiers"); number("114", "Par SMS") }
            RPBox {
                DPLink(icon: "flag", title: "Signaler un problème") { report(Self.accident) }
                RPLine()
                DPLink(icon: "checkmark.circle", title: "Les bons réflexes") { page = Self.habits }
                RPLine()
                DPLink(icon: "scalemass", title: "Charte du chauffeur") { page = Self.charter }
            }
        }
    }

    private func detail(_ p: Page) -> some View {
        Screen(p.title, onClose: { page = nil }) {
            if !p.steps.isEmpty {
                RPBox {
                    ForEach(p.steps.indices, id: \.self) { i in
                        if i > 0 { RPLine() }
                        RPStep(mark: "\(i + 1)", title: p.steps[i].0, detail: p.steps[i].1)
                    }
                }
            } else if !p.folds.isEmpty { DPFolds(items: p.folds) }
            else { RPPanel { Text(p.text).font(.system(size: 15.5)).foregroundColor(.white).lineSpacing(4).fixedSize(horizontal: false, vertical: true) } }
            if p.folds.isEmpty {
                emergency
                RPButton(title: p.report, icon: "flag", white: false) { report(p) }
            }
        }
    }

    private func report(_ p: Page) { write = TeamNote(subject: p.subject, title: p.report) }

    private var emergency: some View {
        Button { open("tel://112") } label: {
            HStack(spacing: 14) {
                Image(systemName: "phone").font(.system(size: 21))
                VStack(alignment: .leading, spacing: 2) {
                    Text("Appeler les secours").font(.system(size: 18, weight: .bold))
                    Text("112 · gratuit, 24 h/24").font(.system(size: 13.5)).opacity(0.85)
                }
                Spacer()
            }.foregroundColor(.white).padding(18).background(RoundedRectangle(cornerRadius: 20).fill(Color(sd: 0xC93A3A)))
        }.buttonStyle(TapStyle())
    }
    private func number(_ value: String, _ name: String) -> some View {
        Button { open(value == "114" ? "sms:114" : "tel://\(value)") } label: {
            VStack(spacing: 2) {
                Text(value).font(.system(size: 18, weight: .bold)).foregroundColor(.white)
                Text(name).font(.system(size: 12.5)).foregroundColor(Theme.muted).lineLimit(1).minimumScaleFactor(0.7)
            }.frame(maxWidth: .infinity, minHeight: 62).background(RoundedRectangle(cornerRadius: 16).fill(Theme.card)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
        }.buttonStyle(TapStyle())
    }
    private func open(_ link: String) { if let url = URL(string: link) { UIApplication.shared.open(url) } }
}

// MARK: - Chauffeur : Gold, feuille de route, notes

/// Abonnement Gold vendu par Apple dans l'app : prix de l'App Store, achat, restauration, reçu envoyé au serveur.
@MainActor
final class AppleGold: ObservableObject {
    static let shared = AppleGold()
    static let productId = "fr.strasdrive.gold.monthly"
    @Published var product: StoreKit.Product?
    /// Jours d'essai offerts à ce compte Apple ; 0 s'il n'y a pas droit.
    @Published var trialDays = 0
    @Published var ready = false
    private var updates: Task<Void, Never>?

    func load() async {
        if product == nil { product = try? await StoreKit.Product.products(for: [Self.productId]).first }
        trialDays = 0
        if let plan = product?.subscription, let offer = plan.introductoryOffer, offer.paymentMode == .freeTrial, await plan.isEligibleForIntroOffer {
            let unit = offer.period.unit
            trialDays = offer.period.value * (unit == .day ? 1 : unit == .week ? 7 : unit == .month ? 30 : 365)
        }
        ready = true
    }

    /// Renouvellements et achats terminés plus tard (accord d'un parent, banque).
    func listen() {
        guard updates == nil else { return }
        updates = Task {
            for await result in StoreKit.Transaction.updates {
                if (try? await self.send([result.jwsRepresentation])) != nil, case .verified(let done) = result { await done.finish() }
            }
        }
    }

    /// Achat : nil si la personne a annulé.
    func buy(for userId: String) async throws -> JSON? {
        guard let product = product, let account = UUID(uuidString: userId) else { throw NativeError(message: "L’abonnement n’est pas disponible pour le moment. Réessayez.") }
        switch try await product.purchase(options: [.appAccountToken(account)]) {
        case .success(let result):
            let answer = try await send([result.jwsRepresentation])
            if case .verified(let done) = result { await done.finish() }
            return answer
        case .pending: throw NativeError(message: "Achat en attente. Gold s’activera dès qu’Apple l’aura validé.")
        case .userCancelled: return nil
        @unknown default: return nil
        }
    }

    /// Abonnement déjà payé sur ce compte Apple.
    func sync() async throws -> JSON? {
        var receipts: [String] = []
        for await result in StoreKit.Transaction.currentEntitlements where result.unsafePayloadValue.productID == Self.productId { receipts.append(result.jwsRepresentation) }
        return receipts.isEmpty ? nil : try await send(receipts)
    }

    private func send(_ receipts: [String]) async throws -> JSON {
        try await NativeAPI.shared.call("POST", "/drivers/me/gold/account", body: ["action": "apple", "receipts": receipts]).o("account")
    }
}

/// Accord pour l'assistant automatique (Claude, d'Anthropic), demandé une seule fois, avant le premier message à l'assistance.
@MainActor
enum AssistantConsent {
    static let title = "Réponse par une intelligence artificielle"
    static let text = "Un assistant automatique peut vous répondre tout de suite. C’est Claude, une intelligence artificielle de la société Anthropic (États-Unis).\n\nIl reçoit votre message et un résumé de vos cinq dernières courses : date, état, prix, moyen de paiement et distance. Votre nom et votre e-mail ne lui sont pas envoyés."
    /// Compte dont le choix est déjà connu.
    private static var known = ""

    nonisolated static func asks(_ path: String) -> Bool {
        ["/users/me/support", "/drivers/me/inbox/support", "/drivers/me/feedback"].contains(path) || (path.hasPrefix("/rides/") && path.hasSuffix("/dispute"))
    }

    /// Une panne ici n'empêche jamais d'écrire : sans accord enregistré, un responsable répond.
    static func ensure() async {
        let me = Session.current?.user.s("id") ?? ""
        guard known != me || me.isEmpty, let res = try? await NativeAPI.shared.call("GET", "/users/me/assistant") else { return }
        if res.s("choice").isEmpty {
            guard let choice = await ask() else { return }
            guard (try? await NativeAPI.shared.call("POST", "/users/me/assistant", body: ["choice": choice])) != nil else { return }
        }
        known = me
    }

    static func ask() async -> String? {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first { $0.activationState == .foregroundActive }
        guard var top = scene?.windows.first(where: { $0.isKeyWindow })?.rootViewController else { return nil }
        while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
        return await withCheckedContinuation { done in
            let alert = UIAlertController(title: title, message: text, preferredStyle: .alert)
            alert.overrideUserInterfaceStyle = .dark
            alert.addAction(UIAlertAction(title: "Parler à une personne", style: .default) { _ in done.resume(returning: "no") })
            let yes = UIAlertAction(title: "Accepter", style: .default) { _ in done.resume(returning: "yes") }
            alert.addAction(yes); alert.preferredAction = yes
            top.present(alert, animated: true)
        }
    }
}

/// Carte de membre Gold, avantages, puis abonnement vendu et géré par Apple.
struct GoldView: View {
    @EnvironmentObject var session: Session
    @ObservedObject private var store = AppleGold.shared
    @State private var account: JSON = [:]
    @State private var loading = true
    @State private var busy = false
    @State private var error = ""
    @State private var info = ""
    @State private var confirmCancel = false
    private static let gold = Color(sd: 0xE5B869)

    private var byApple: Bool { account.b("apple") }
    private var ending: Bool { account.b("canceling") && account.b("gold") }
    private var price: String { store.product.map { "\($0.displayPrice) par mois" } ?? "Abonnement mensuel" }
    private var subscribed: Bool { ["trialing", "active", "past_due"].contains(account.s("status")) }
    /// Accès sans abonnement payant : rien à payer ni à résilier.
    private var free: Bool { account.b("included") && !subscribed }
    private var member: Bool { subscribed || free }

    var body: some View {
        Screen("Gold") {
            if loading { ProgressView().tint(.white).frame(maxWidth: .infinity) }
            ErrorText(message: error)
            if account.isEmpty {
                if !loading { RPButton(title: "Réessayer", white: false, busy: busy) { act("refresh") } }
            } else {
                card
                if !info.isEmpty { Text(info).font(.system(size: 14.5)).foregroundColor(Theme.ok) }
                if member { RPTitle(text: "Vos avantages") }
                RPBox {
                    benefit("qrcode", "0 % sur vos clients favoris", "")
                    if !free { RPLine(); benefit("percent", "5 % sur les autres courses", "Au lieu de 10 %") }
                    RPLine(); benefit("clock", "45 secondes pour vous seul", "Quand un client favori commande")
                    RPLine(); benefit("tram", "Gare et aéroport en direct", "Arrivées et départs des trains et avions")
                }
                if !member { offer }
                if subscribed {
                    if byApple { RPButton(title: "Gérer mon abonnement", white: false) { manage() } }
                    else if account.b("canceling") { RPButton(title: "Reprendre mon abonnement", busy: busy) { act("resume") } }
                    else { Button("Résilier") { confirmCancel = true }.font(.system(size: 15.5, weight: .bold)).foregroundColor(Theme.danger).frame(maxWidth: .infinity, minHeight: 46).disabled(busy) }
                }
            }
        }
        .alert("Résilier StrasDrive Gold ?", isPresented: $confirmCancel) {
            Button("Résilier", role: .destructive) { act("cancel") }
            Button("Garder Gold", role: .cancel) {}
        } message: { Text("Vous gardez Gold jusqu’à la fin de la période en cours. Rien ne sera prélevé ensuite.") }
        .task {
            await store.load()
            if let mine = try? await store.sync() { account = mine; loading = false } else { await load(["action": "refresh"], quiet: true) }
        }
    }

    /// Prix, durée, conditions et restauration : demandés par Apple à côté du bouton d'achat.
    @ViewBuilder private var offer: some View {
        if store.product != nil {
            RPButton(title: store.trialDays > 0 ? "Essayer \(store.trialDays) jours gratuits" : "Activer Gold · \(price)", busy: busy) { buy() }
            DPNote(text: (store.trialDays > 0 ? "Ensuite \(price), commission réduite dès le premier paiement. " : "") + "Abonnement d’un mois, renouvelé automatiquement et débité par Apple. Résiliable à tout moment dans les réglages de votre compte Apple, au moins 24 heures avant la fin de la période.")
        } else if store.ready { DPNote(text: "L’abonnement n’est pas disponible pour le moment.") }
        HStack(spacing: 18) {
            Button("Restaurer") { restore() }.disabled(busy)
            Button("Conditions") { AppPage.open("https://strasdrive.fr/terms") }
            Button("Confidentialité") { AppPage.open("https://strasdrive.fr/privacy") }
        }.font(.system(size: 13.5)).foregroundColor(Theme.muted).frame(maxWidth: .infinity)
    }

    private func buy() {
        guard !busy else { return }
        if !account.b("approved") { error = "Votre compte chauffeur doit être approuvé avant d’activer Gold."; return }
        busy = true; error = ""; info = ""
        Task {
            do { if let mine = try await store.buy(for: session.user.s("id")) { account = mine } } catch { self.error = error.localizedDescription }
            busy = false
        }
    }

    private func restore() {
        guard !busy else { return }
        busy = true; error = ""; info = ""
        Task {
            do {
                try await AppStore.sync()
                if let mine = try await store.sync() { account = mine } else { info = "Aucun abonnement Gold sur ce compte Apple." }
            } catch StoreKitError.userCancelled { } catch { self.error = error.localizedDescription }
            busy = false
        }
    }

    private func manage() {
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first(where: { $0.activationState == .foregroundActive }) else { return }
        Task { try? await AppStore.showManageSubscriptions(in: scene) }
    }

    private var card: some View {
        ZStack(alignment: .topTrailing) {
            Image(systemName: "crown").font(.system(size: 170)).foregroundColor(Self.gold.opacity(0.13)).offset(x: 34, y: -22)
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    (Text("StrasDrive ").foregroundColor(.white) + Text("Gold").foregroundColor(Self.gold)).font(.system(size: 17, weight: .bold))
                    Spacer()
                    if member { Text(label).font(.system(size: 13, weight: .bold)).foregroundColor(tint).padding(.horizontal, 12).padding(.vertical, 6).background(Capsule().fill(tint.opacity(0.17))) }
                    else { Image(systemName: "crown").font(.system(size: 20)).foregroundColor(Self.gold) }
                }
                Spacer(minLength: 50)
                Text(member ? (session.name.isEmpty ? "Membre Gold" : session.name) : price).font(.system(size: 22, weight: .bold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.7)
                if !sentence.isEmpty { Text(sentence).font(.system(size: 14)).foregroundColor(Color(sd: 0xE6DCC6)).padding(.top, 4).fixedSize(horizontal: false, vertical: true) }
            }.padding(20)
        }
        .frame(maxWidth: .infinity, minHeight: 200)
        .background(LinearGradient(colors: [Color(sd: 0x3A2C12), Color(sd: 0x14100A), .black], startPoint: .topLeading, endPoint: .bottomTrailing))
        .clipShape(RoundedRectangle(cornerRadius: 22)).overlay(RoundedRectangle(cornerRadius: 22).stroke(Color(sd: 0x6B5426), lineWidth: 1))
    }

    private var label: String {
        if free { return "Actif" }
        if ending { return "Résilié" }
        return ["trialing": "Essai gratuit", "active": "Actif", "past_due": "Paiement refusé"][account.s("status")] ?? ""
    }
    private var tint: Color { account.s("status") == "past_due" ? Theme.danger : ending ? Theme.warning : Theme.ok }
    private var sentence: String {
        if free { return "" }
        if byApple { return (account.s("status") == "trialing" ? "Essai gratuit jusqu’au " : "Actif jusqu’au ") + day(account.s("endsAt")) + ", puis renouvelé par Apple." }
        if ending { return "Actif jusqu’au \(day(account.s("endsAt"))), puis plus aucun prélèvement." }
        switch account.s("status") {
        case "trialing": return account.has("renewsAt") ? "Gratuit jusqu’au \(day(account.s("renewsAt")))." : "Gratuit jusqu’au \(day(account.s("endsAt")))."
        case "active": return "Prochain paiement le \(day(account.s("renewsAt")))"
        case "past_due": return "Votre banque a refusé le dernier paiement."
        default: return "Sans engagement"
        }
    }

    private func benefit(_ icon: String, _ title: String, _ text: String) -> some View {
        HStack(spacing: 12) {
            Image(systemName: icon).font(.system(size: 17)).foregroundColor(.white).frame(width: 24)
            RPText(title: title, detail: member ? "" : text)
        }.frame(minHeight: 54)
    }

    private func day(_ iso: String) -> String { webFormatIso(iso, "d MMMM yyyy") }

    private func act(_ action: String) { Task { await load(["action": action]) } }

    private func load(_ body: JSON, quiet: Bool = false) async {
        guard !busy else { return }
        busy = true; error = ""; info = ""
        do {
            var res: JSON
            do { res = try await NativeAPI.shared.call("POST", "/drivers/me/gold/account", body: body) }
            catch { if quiet { res = try await NativeAPI.shared.call("GET", "/drivers/me/gold/account") } else { throw error } }
            if res.has("account") { account = res.o("account") }
            info = res.s("message")
        } catch { self.error = error.localizedDescription }
        busy = false; loading = false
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

/// Étoiles blanches, une de plus à chaque niveau ; gris foncé tant que le badge n'est pas obtenu.
struct StarBadge: View {
    let threshold: Int
    var earned = true
    var size: CGFloat = 92
    private static let tiers = [50, 100, 500, 1000, 5000, 10000, 50000]
    private static let sizes: [Double] = [25, 17, 15, 13, 12, 11, 11]
    private static func at(_ angle: Double, _ r: Double) -> CGPoint {
        CGPoint(x: 60 + r * cos((angle - 90) * .pi / 180), y: 60 + r * sin((angle - 90) * .pi / 180))
    }
    private static func places(_ level: Int) -> [CGPoint] {
        switch level {
        case 0: return [CGPoint(x: 60, y: 60)]
        case 1: return [CGPoint(x: 40, y: 60), CGPoint(x: 80, y: 60)]
        case 2: return [CGPoint(x: 60, y: 42), CGPoint(x: 41, y: 75), CGPoint(x: 79, y: 75)]
        case 3: return [CGPoint(x: 60, y: 34), CGPoint(x: 86, y: 60), CGPoint(x: 60, y: 86), CGPoint(x: 34, y: 60)]
        case 4: return (0..<5).map { at(72 * Double($0), 29) }
        case 5: return (0..<6).map { at(60 * Double($0), 30) }
        default: return [CGPoint(x: 60, y: 60)] + (0..<6).map { at(60 * Double($0), 33) }
        }
    }
    private struct Stars: Shape {
        let level: Int
        func path(in rect: CGRect) -> Path {
            var path = Path()
            let scale = rect.width / 120, radius = StarBadge.sizes[level]
            for center in StarBadge.places(level) {
                for i in 0..<10 {
                    let p = StarBadge.at(36 * Double(i), i % 2 == 0 ? radius : radius * 0.42)
                    let point = CGPoint(x: (p.x - 60 + center.x) * scale, y: (p.y - 59 + center.y) * scale)
                    if i == 0 { path.move(to: point) } else { path.addLine(to: point) }
                }
                path.closeSubpath()
            }
            return path
        }
    }
    var body: some View {
        let level = Self.tiers.firstIndex(of: threshold) ?? 0
        ZStack {
            if earned { Stars(level: level).fill(Color.white).blur(radius: size / 24).opacity(0.42) }
            Stars(level: level).fill(Color.white)
            Stars(level: level).stroke(Color.white, style: StrokeStyle(lineWidth: size / 75, lineJoin: .round))
        }.frame(width: size, height: size).opacity(earned ? 1 : 0.22)
    }
}

/// Mon profil : badge obtenu en haut à droite, trois chiffres, les sept distinctions.
struct DriverProfileView: View {
    @State private var data: JSON = [:]
    @State private var error = ""
    @State private var push: String?

    private func number(_ value: Int) -> String {
        let f = NumberFormatter(); f.numberStyle = .decimal; f.locale = Locale(identifier: "fr_FR")
        return f.string(from: NSNumber(value: value)) ?? "\(value)"
    }

    var body: some View {
        let result = data.o("achievements"), badges = result.a("badges"), stars = result.i("count")
        let current = badges.last { $0.b("earned") }, next = badges.first { !$0.b("earned") }
        Screen("Mon profil") {
            ErrorText(message: error)
            if data.isEmpty { if error.isEmpty { ProgressView().tint(.white).frame(maxWidth: .infinity) } }
            else {
                HStack(spacing: 13) {
                    WebAvatar(name: data.s("name"), url: data.s("avatar"))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(data.s("name")).font(.system(size: 18, weight: .bold)).foregroundColor(.white).lineLimit(1)
                        Text("\(data.o("vehicle").s("make")) \(data.o("vehicle").s("model"))").font(.system(size: 13)).foregroundColor(Theme.muted).lineLimit(1)
                        if data.has("memberSince") { Text("Depuis \(webFormatIso(data.s("memberSince"), "MMMM yyyy"))").font(.system(size: 13)).foregroundColor(Theme.muted) }
                    }
                    Spacer(minLength: 4)
                    if let badge = current { StarBadge(threshold: badge.i("threshold")) }
                    else {
                        Image(systemName: "rosette").font(.system(size: 26)).foregroundColor(Color(sd: 0x55585F)).frame(width: 88, height: 88)
                            .overlay(Circle().stroke(Color(sd: 0x3A3A40), style: StrokeStyle(lineWidth: 2, dash: [6, 5]))).accessibilityLabel("Pas encore de badge")
                    }
                }
                RPBox {
                    HStack(spacing: 0) {
                        Button { push = "ratings" } label: { figure(data.o("rating").has("average") ? String(format: "%.2f", data.o("rating").d("average")).replacingOccurrences(of: ".", with: ",") : "—", "note") }.buttonStyle(TapStyle())
                        figure(number(data.i("completedTrips")), "courses")
                        figure(number(stars), "étoiles")
                    }.padding(.vertical, 14)
                }
                RPTitle(text: "Vos distinctions")
                RPBox {
                    ForEach(Array(badges.enumerated()), id: \.offset) { index, badge in
                        let earned = badge.b("earned"), step = badge.i("threshold")
                        if index > 0 { RPLine() }
                        HStack(spacing: 13) {
                            StarBadge(threshold: step, earned: earned, size: 46)
                            RPText(title: badge.s("name"), detail: "\(number(step)) étoiles", titleTint: earned ? .white : Theme.muted)
                            if step == current?.i("threshold") { Text("Actuel").font(.system(size: 13, weight: .bold)).foregroundColor(.white).padding(.horizontal, 12).padding(.vertical, 6).background(Capsule().fill(Color.white.opacity(0.12))) }
                            else if earned { Image(systemName: "checkmark.circle").font(.system(size: 18)).foregroundColor(Theme.ok) }
                            else if step == next?.i("threshold") { Text("\(number(stars)) / \(number(step))").font(.system(size: 14)).foregroundColor(.white) }
                            else { Image(systemName: "lock").font(.system(size: 15)).foregroundColor(Color(sd: 0x55585F)) }
                        }.frame(minHeight: 66)
                    }
                }
                DPNote(text: "Toutes les notes comptent : 5 étoiles + 4 étoiles = 9. Elles s’ajoutent 12 heures après la course.")
                RPBox { DPLink(icon: "person", title: "Mes informations") { push = "infos" } }
            }
        }
        .background(Group {
            NavigationLink(destination: RatingsView(), tag: "ratings", selection: $push) { EmptyView() }
            NavigationLink(destination: RiderAccountView(mode: "driver"), tag: "infos", selection: $push) { EmptyView() }
        })
        .task {
            do { data = try await NativeAPI.shared.call("GET", "/drivers/me/achievements") }
            catch { if !Task.isCancelled { self.error = error.localizedDescription } }
        }
    }
    private func figure(_ value: String, _ name: String) -> some View {
        VStack(spacing: 3) {
            Text(value).font(.system(size: 20, weight: .bold)).foregroundColor(.white)
            Text(name).font(.system(size: 13)).foregroundColor(Theme.muted).lineLimit(1).minimumScaleFactor(0.7)
        }.frame(maxWidth: .infinity).contentShape(Rectangle())
    }
}

/// Mes notes : la note en très grand, puis les avis ; un anneau tant qu'il manque des notes.
struct RatingsView: View {
    @State private var data: JSON = [:]
    @State private var error = ""

    var body: some View {
        let threshold = max(1, data.i("threshold", 50)), count = data.i("count")
        Screen("Mes notes") {
            ErrorText(message: error)
            if data.isEmpty { if error.isEmpty { ProgressView().tint(.white).frame(maxWidth: .infinity) } }
            else if data.b("locked") {
                let missing = max(1, threshold - count)
                VStack(spacing: 0) {
                    ZStack {
                        Circle().stroke(Color(sd: 0x2A2A2E), lineWidth: 10)
                        if count > 0 { Circle().trim(from: 0, to: min(1, CGFloat(count) / CGFloat(threshold))).stroke(Color.white, style: StrokeStyle(lineWidth: 10, lineCap: .round)).rotationEffect(.degrees(-90)) }
                        VStack(spacing: 2) {
                            Text("\(count)").font(.system(size: 42, weight: .bold)).foregroundColor(.white)
                            Text("sur \(threshold)").font(.system(size: 14)).foregroundColor(Theme.muted)
                        }
                    }.frame(width: 170, height: 170).padding(.top, 60)
                    Text("Encore \(missing) note\(missing > 1 ? "s" : "")").font(.system(size: 21, weight: .bold)).foregroundColor(.white).padding(.top, 26)
                    Text("Le détail de vos notes et les avis s’ouvrent à partir de \(threshold) notes.").font(.system(size: 15)).foregroundColor(Theme.muted).multilineTextAlignment(.center).padding(.top, 6).padding(.horizontal, 20)
                }.frame(maxWidth: .infinity)
            } else {
                let five = data.a("distribution").first { $0.i("stars") == 5 }?.i("count") ?? 0
                VStack(spacing: 4) {
                    Text(data.has("average") ? String(format: "%.2f", data.d("average")).replacingOccurrences(of: ".", with: ",") : "—").font(.system(size: 74, weight: .bold)).foregroundColor(.white)
                    Text("★★★★★").font(.system(size: 21)).tracking(6).foregroundColor(.white)
                    Text("\(count) note\(count > 1 ? "s" : ""), dont \(five) à 5 étoiles").font(.system(size: 15)).foregroundColor(Theme.muted).padding(.top, 4)
                }.frame(maxWidth: .infinity).padding(.vertical, 10)
                let comments = data.a("comments")
                ForEach(Array(comments.enumerated()), id: \.offset) { _, c in
                    RPBox {
                        VStack(alignment: .leading, spacing: 5) {
                            Text(String(repeating: "★", count: max(1, min(5, c.i("stars", 5))))).font(.system(size: 13)).tracking(3).foregroundColor(.white)
                            Text(c.s("text", c.s("comment"))).font(.system(size: 15)).foregroundColor(.white).fixedSize(horizontal: false, vertical: true)
                        }.padding(.vertical, 13)
                    }
                }
                if comments.isEmpty { DPNote(text: "Aucun avis écrit pour le moment.") }
                DPNote(text: "Avis anonymes, affichés après 12 heures")
            }
        }
        .task {
            do { data = try await NativeAPI.shared.call("GET", "/drivers/me/ratings") }
            catch { if !Task.isCancelled { self.error = error.localizedDescription } }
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
                registerOfferIsland()
            }
        }
        if let token = lastToken { send(token) }
        registerOfferIsland()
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

// MARK: - Course dans la Dynamic Island et sur l'écran verrouillé

extension Notification.Name { static let strasDriveOfferAccept = Notification.Name("strasDriveOfferAccept") }

/// « Accepter » touché hors de l'app : l'app s'ouvre et l'accueil chauffeur envoie la réponse.
enum OfferLink {
    private static var pending: (id: String, at: Date)?
    static func accept(_ id: String) {
        guard !id.isEmpty else { return }
        pending = (id, Date())
        DispatchQueue.main.async { NotificationCenter.default.post(name: .strasDriveOfferAccept, object: nil) }
    }
    static func take() -> String? {
        defer { pending = nil }
        // Une offre dure quinze secondes : une demande plus ancienne ne compte plus.
        guard let p = pending, Date().timeIntervalSince(p.at) < 30 else { return nil }
        return p.id
    }
    @discardableResult static func open(_ url: URL) -> Bool {
        guard url.scheme == "strasdrive", url.host == "offer" else { return false }
        if url.path == "/accept", let id = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "ride" })?.value { accept(id) }
        return true
    }
}

/// Fait connaître ce téléphone au serveur pour les cartes de course.
func registerOfferIsland() {
    guard #available(iOS 16.2, *) else { return }
    Task { @MainActor in OfferIsland.shared.register() }
}

/// Île du client : suit sa course à chaque lecture ; nil la ferme.
@MainActor
func showRiderIsland(_ ride: JSON?) {
    guard #available(iOS 16.2, *) else { return }
    OfferIsland.shared.showRide(ride)
}

/// Ferme la carte d'une course (réponse donnée, course partie).
func closeOfferIsland(_ rideId: String) {
    guard #available(iOS 16.2, *) else { return }
    Task { for activity in Activity<GenericAttributes>.activities where activity.attributes.id == rideId { await activity.end(nil, dismissalPolicy: .immediate) } }
}

/// Le serveur ouvre la carte de la course à distance (iOS 17.2 et plus) ; ici, le téléphone se fait connaître et la ferme à temps.
@available(iOS 16.2, *)
@MainActor
final class OfferIsland {
    static let shared = OfferIsland()
    private static let deviceKey = "strasdrive.island.device"
    private var started = false
    private var startToken: String?
    private var watched: Set<String> = []

    func start() {
        guard !started else { return }
        started = true
        OfferAnswer.refuse = { id in _ = try? await NativeAPI.shared.call("POST", "/rides/\(id)/decline", body: [:]) }
        for activity in Activity<GenericAttributes>.activities { watch(activity) }
        Task { for await activity in Activity<GenericAttributes>.activityUpdates { watch(activity) } }
        Task { for await _ in ActivityAuthorizationInfo().activityEnablementUpdates { register() } }
        if #available(iOS 17.2, *) {
            Task {
                for await data in Activity<GenericAttributes>.pushToStartTokenUpdates {
                    startToken = Self.hex(data)
                    register()
                }
            }
        }
    }

    /// Relie ce téléphone au compte. Activités en direct coupées dans les réglages : la notification classique reprend.
    func register() {
        guard let start = startToken, let push = NativePush.lastToken, NativeAPI.shared.hasSession else { return }
        let device = SHA256.hash(data: Data(push.lowercased().utf8)).map { String(format: "%02x", $0) }.joined()
        UserDefaults.standard.set(device, forKey: Self.deviceKey)
        let on = ActivityAuthorizationInfo().areActivitiesEnabled
        Task { _ = try? await NativeAPI.shared.call(on ? "POST" : "DELETE", "/notifications/live-activity-token", body: ["token": start, "deviceId": device, "cards": true]) }
    }

    /// Course du client : ouverte par l'app quand il la regarde, par le serveur quand elle est fermée. Jamais deux îles pour une course.
    private static let riderKey = "strasdrive.island.ride"

    private func riderCards(_ rideId: String? = nil) -> [Activity<GenericAttributes>] {
        Activity<GenericAttributes>.activities.filter { $0.attributes.staticValues["type"] == "rider_ride" && (rideId == nil || $0.attributes.id == rideId) }.sorted { $0.id < $1.id }
    }

    func showRide(_ ride: JSON?) {
        let id = ride?.s("id") ?? ""
        let values = (ride?["island"] as? [String: String]) ?? [:]
        guard !id.isEmpty, !values.isEmpty else {
            // Plus de course, ou chauffeur reparti : l'île se ferme, et pourra revenir avec un nouveau chauffeur.
            UserDefaults.standard.removeObject(forKey: Self.riderKey)
            for old in riderCards() { Task { await old.end(nil, dismissalPolicy: .immediate) } }
            return
        }
        for old in riderCards() where old.attributes.id != id { Task { await old.end(nil, dismissalPolicy: .immediate) } }
        let cards = riderCards(id)
        if let card = cards.first {
            for twin in cards.dropFirst() { Task { await twin.end(nil, dismissalPolicy: .immediate) } }
            UserDefaults.standard.set(id, forKey: Self.riderKey)
            if card.content.state.values != values { Task { await card.update(ActivityContent(state: .init(values: values), staleDate: nil)) } }
            return
        }
        // Fermée au doigt par le client : elle ne revient pas toute seule. Sans mise à jour à distance, l'heure resterait figée : pas d'île.
        guard #available(iOS 17.2, *), UIApplication.shared.applicationState == .active, ActivityAuthorizationInfo().areActivitiesEnabled,
              UserDefaults.standard.string(forKey: Self.riderKey) != id, UserDefaults.standard.string(forKey: Self.deviceKey) != nil else { return }
        let attributes = GenericAttributes(id: id, staticValues: ["type": "rider_ride"])
        if (try? Activity.request(attributes: attributes, content: ActivityContent(state: .init(values: values), staleDate: nil), pushType: .token)) != nil {
            UserDefaults.standard.set(id, forKey: Self.riderKey)
        }
    }

    private func watchRide(_ activity: Activity<GenericAttributes>) {
        guard watched.insert(activity.id).inserted else { return }
        let rideId = activity.attributes.id, activityId = activity.id
        for twin in riderCards(rideId).dropFirst() { Task { await twin.end(nil, dismissalPolicy: .immediate) } }
        Task { for await data in activity.pushTokenUpdates { await Self.send(Self.hex(data), rideId: rideId, activityId: activityId) } }
    }

    private func watch(_ activity: Activity<GenericAttributes>) {
        if activity.attributes.staticValues["type"] == "rider_ride" { watchRide(activity); return }
        guard activity.attributes.staticValues["type"] == "driver_offer", watched.insert(activity.id).inserted else { return }
        let rideId = activity.attributes.id, activityId = activity.id
        // Jeton de cette carte : le serveur la ferme dès qu'un autre chauffeur accepte ou que le client annule.
        Task {
            for await data in activity.pushTokenUpdates { await Self.send(Self.hex(data), rideId: rideId, activityId: activityId) }
        }
        // Fin du chrono : la carte disparaît, même sans réseau.
        let end = Double(activity.content.state.values["expiresAt"] ?? "") ?? 0
        Task {
            let left = end - Date().timeIntervalSince1970
            if left > 0 { try? await Task.sleep(nanoseconds: UInt64(left * 1_000_000_000)) }
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }

    private static func send(_ token: String, rideId: String, activityId: String) async {
        guard let device = UserDefaults.standard.string(forKey: deviceKey),
              let url = URL(string: NativeAPI.base + "/live-activity-token?device=\(device)") else { return }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 10
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try? JSONSerialization.data(withJSONObject: ["id": rideId, "activityId": activityId, "token": token])
        guard let answer = try? await URLSession.shared.data(for: request, delegate: nil) else { return }
        // La course est déjà partie pendant l'affichage.
        if ((try? JSONSerialization.jsonObject(with: answer.0)) as? JSON)?.b("closing") == true { closeOfferIsland(rideId) }
    }

    private static func hex(_ data: Data) -> String { data.map { String(format: "%02x", $0) }.joined() }
}

// MARK: - Boutons sur la notification d'offre (catégorie RIDE_OFFER envoyée par le serveur)

final class OfferActionHandler: NSObject, UNUserNotificationCenterDelegate {
    static let shared = OfferActionHandler()
    static let acceptAction = "ACCEPT_OFFER"
    static let refuseAction = "REFUSE_OFFER"
    static let thankAction = "THANK_TIP"
    /// Délégué précédent (Capacitor) : tout ce qui n'est pas le bouton « Accepter » lui est transmis.
    private weak var next: UNUserNotificationCenterDelegate?

    /// Enregistre le bouton et s'intercale devant le délégué existant. Rappelée à chaque démarrage : sans effet si déjà en place.
    static func install() {
        let center = UNUserNotificationCenter.current()
        // Accepter ouvre l'app, qui vérifie la course et lance la navigation ; Refuser répond sans l'ouvrir.
        let accept = UNNotificationAction(identifier: acceptAction, title: "Accepter", options: [.foreground])
        let refuse = UNNotificationAction(identifier: refuseAction, title: "Refuser", options: [.destructive])
        // Pourboire : remercier répond sans ouvrir l'app.
        let thank = UNNotificationAction(identifier: thankAction, title: "Remercier", options: [])
        center.getNotificationCategories { existing in
            let others = existing.filter { $0.identifier != "RIDE_OFFER" && $0.identifier != "RIDE_TIP" }
            center.setNotificationCategories(others.union([UNNotificationCategory(identifier: "RIDE_OFFER", actions: [accept, refuse], intentIdentifiers: [], options: []), UNNotificationCategory(identifier: "RIDE_TIP", actions: [thank], intentIdentifiers: [], options: [])]))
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
        // Réservation annulée pendant que l'app est ouverte : l'onglet « Réserv » se relit tout de suite.
        if notification.request.content.userInfo["type"] as? String == "reservation_canceled" { Saved.publish("PUSH", "/drivers/me/accepted-reservations", nil, [:]) }
        // Accueil chauffeur à l'écran : il montre déjà le pourboire et son bouton.
        if notification.request.content.userInfo["type"] as? String == "ride_tip" {
            Task { @MainActor in completionHandler(DriverModel.homeOnScreen && !NativeGuidance.shared.active && NativeLive.shared.ready ? [] : [.banner, .sound]) }
            return
        }
        if let next, next.responds(to: #selector(UNUserNotificationCenterDelegate.userNotificationCenter(_:willPresent:withCompletionHandler:))) {
            next.userNotificationCenter?(center, willPresent: notification, withCompletionHandler: completionHandler)
        } else {
            completionHandler([.banner, .sound])
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler completionHandler: @escaping () -> Void) {
        let offerId = response.notification.request.content.userInfo["rideId"] as? String ?? ""
        if response.actionIdentifier == Self.acceptAction { OfferLink.accept(offerId); completionHandler(); return }
        guard response.actionIdentifier == Self.refuseAction || response.actionIdentifier == Self.thankAction else {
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
        guard !offerId.isEmpty else { completionHandler(); return }
        let answer = response.actionIdentifier == Self.thankAction ? "thank" : "decline"
        let background = BackgroundTime()
        background.id = UIApplication.shared.beginBackgroundTask { UIApplication.shared.endBackgroundTask(background.id) }
        Task {
            // Refus non transmis : l'offre expire toute seule côté serveur.
            _ = try? await NativeAPI.shared.call("POST", "/rides/\(offerId)/\(answer)", body: [:])
            await MainActor.run {
                completionHandler()
                UIApplication.shared.endBackgroundTask(background.id)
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
    struct Trip { var pickup: Place?; var stops: [Place] = []; var dropoff: Place? }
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
    guard let here = await NativeLocation.shared.here() else { return nil }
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
    @Namespace private var space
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
                    .background(ZStack { if on { Capsule().fill(soft ? Color.white.opacity(0.12) : Color.white).matchedGeometryEffect(id: "pastille", in: space) } })
                    .contentShape(Capsule())
                }.buttonStyle(TapStyle())
            }
        }
        .animation(.spring(response: 0.28, dampingFraction: 0.86), value: value)
        .padding(4).background(Capsule().fill(Theme.card)).overlay(Capsule().stroke(Color(sd: 0x2F2F33), lineWidth: 1))
    }
}

/// Recherche d'adresse pendant la frappe (même service que le site : /geo/search).
final class AddressFinder: ObservableObject {
    @Published var query = ""
    @Published var results: [Place] = []
    @Published var busy = false
    @Published var message = ""
    private var task: Task<Void, Never>?

    func clear() { task?.cancel(); query = ""; results = []; busy = false; message = "" }

    func type(_ text: String) {
        query = text; message = ""; task?.cancel()
        let q = text.trimmingCharacters(in: .whitespaces)
        if q.count < 2 { results = []; busy = false; return }
        var safe = CharacterSet.urlQueryAllowed
        safe.remove(charactersIn: "&+=#")
        let path = "/geo/search?q=" + (q.addingPercentEncoding(withAllowedCharacters: safe) ?? "")
        task = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 300_000_000)
            if Task.isCancelled { return }
            self?.busy = true
            do {
                let found = try await NativeAPI.shared.call("GET", path).a("results").map(Place.init)
                if Task.isCancelled { return }
                self?.results = Array(found.prefix(5))
                self?.message = found.isEmpty ? "Aucune adresse trouvée." : ""
            } catch {
                if Task.isCancelled { return }
                self?.results = []; self?.message = error.localizedDescription
            }
            self?.busy = false
        }
    }
}

/// Une adresse qui s'écrit sur place : toucher la ligne ouvre seulement le clavier.
struct AddressInput: View {
    let id: String
    let hint: String
    let place: Place?
    @ObservedObject var finder: AddressFinder
    @Binding var active: String?
    var focus: FocusState<String?>.Binding
    /// Le texte change : l'ancienne adresse ne vaut plus.
    let onClear: () -> Void
    let onDone: () -> Void
    private var on: Bool { active == id }

    var body: some View {
        HStack(spacing: 0) {
            TextField("", text: Binding(get: { on ? finder.query : (place?.address ?? "") }, set: { typed($0) }),
                      prompt: Text(on ? (place?.address ?? hint) : hint).foregroundColor(Theme.muted))
                .font(.system(size: 15.5, weight: place == nil || on ? .regular : .semibold)).foregroundColor(.white).tint(.white)
                .disableAutocorrection(true).submitLabel(.done).focused(focus, equals: id).onSubmit(onDone)
                .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
            if on && !finder.query.isEmpty {
                Button { finder.clear(); focus.wrappedValue = id } label: { Image(systemName: "xmark.circle.fill").font(.system(size: 17)).foregroundColor(Theme.muted).frame(width: 40, height: 44) }
                    .buttonStyle(TapStyle()).accessibilityLabel("Effacer")
            }
        }
        .background(Color.clear.contentShape(Rectangle()).onTapGesture { focus.wrappedValue = id })
        .onChange(of: focus.wrappedValue) { now in
            if now == id { if active != id { active = id; finder.clear() } }
            else if active == id && finder.query.isEmpty { active = nil }
        }
    }

    private func typed(_ text: String) {
        if !on {
            guard focus.wrappedValue == id, text != (place?.address ?? "") else { return }
            active = id
        }
        guard text != finder.query else { return }
        finder.type(text)
        if place != nil && !text.isEmpty { onClear() }
    }
}

/// Les adresses proposées, juste sous le champ.
struct AddressHits: View {
    @ObservedObject var finder: AddressFinder
    /// Propose aussi la position du téléphone tant que rien n'est écrit.
    var here = false
    let onPick: (Place) -> Void
    @State private var locating = false
    var body: some View {
        if !finder.results.isEmpty || finder.busy || !finder.message.isEmpty || (here && finder.query.isEmpty) {
            RPBox {
                if here && finder.query.isEmpty {
                    row("Ma position actuelle", "") { locate() }.disabled(locating).opacity(locating ? 0.5 : 1)
                } else if finder.results.isEmpty {
                    HStack(spacing: 10) {
                        if finder.busy { ProgressView().tint(.white) }
                        Text(finder.busy ? "Recherche…" : finder.message).font(.system(size: 14)).foregroundColor(Theme.muted)
                    }.frame(minHeight: 52)
                }
                ForEach(Array(finder.results.enumerated()), id: \.offset) { i, place in
                    if i > 0 { RPLine() }
                    row(place.name.isEmpty ? place.address : place.name, place.name.isEmpty ? "" : place.address) { onPick(place) }
                }
            }
        }
    }
    private func row(_ title: String, _ detail: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) { RPText(title: title, detail: detail).frame(minHeight: 56).contentShape(Rectangle()) }.buttonStyle(TapStyle())
    }
    private func locate() {
        locating = true
        Task { @MainActor in
            if let place = await riderHere() { onPick(place) } else { finder.message = "Impossible d’obtenir votre position. Autorisez la localisation." }
            locating = false
        }
    }
}

/// Faire défiler la page ferme le clavier : ce qui est dessous redevient visible.
struct DragHidesKeyboard: UIViewRepresentable {
    final class Probe: UIView {
        override func didMoveToWindow() {
            super.didMoveToWindow()
            var parent = superview
            while let view = parent {
                if let scroll = view as? UIScrollView { scroll.keyboardDismissMode = .onDrag; return }
                parent = view.superview
            }
        }
    }
    func makeUIView(context: Context) -> Probe { let view = Probe(); view.isUserInteractionEnabled = false; return view }
    func updateUIView(_ uiView: Probe, context: Context) {}
}

/// Un seul champ d'adresse, avec les propositions dessous.
struct AddressField: View {
    let hint: String
    var place: Place? = nil
    /// Ouvre le clavier dès l'affichage.
    var auto = false
    let onPick: (Place?) -> Void
    @StateObject private var finder = AddressFinder()
    @State private var active: String?
    @FocusState private var focus: String?
    var body: some View {
        VStack(spacing: 10) {
            HStack(spacing: 11) {
                Image(systemName: "magnifyingglass").font(.system(size: 16)).foregroundColor(Theme.muted)
                AddressInput(id: "one", hint: hint, place: place, finder: finder, active: $active, focus: $focus, onClear: { onPick(nil) }, onDone: { if let first = finder.results.first { pick(first) } })
            }
            .padding(.leading, 16).padding(.trailing, 8).background(Capsule().fill(Theme.card)).overlay(Capsule().stroke(Color(sd: 0x2F2F33), lineWidth: 1))
            if active != nil { AddressHits(finder: finder, here: true, onPick: pick) }
        }
        .background(DragHidesKeyboard())
        .task { if auto { for _ in 0..<8 where focus == nil && active == nil { focus = "one"; try? await Task.sleep(nanoseconds: 120_000_000) } } }
    }
    private func pick(_ place: Place) { active = nil; focus = nil; finder.clear(); onPick(place) }
}

/// Départ et arrivée l'un sous l'autre ; on écrit directement dans chaque ligne.
struct RPRoute: View {
    @Binding var pickup: Place?
    @Binding var dropoff: Place?
    /// Ligne où le clavier s'ouvre dès l'affichage : « pickup » ou « dropoff ».
    var start: String? = nil
    /// Sans cadre, quand la fiche est déjà dans un bloc.
    var plain = false
    /// Croix à droite des deux lignes.
    var close: (() -> Void)? = nil
    /// Montré sous les lignes tant que rien n'est écrit (logos de Voyager).
    var below: AnyView? = nil
    var onError: (String) -> Void = { _ in }
    @StateObject private var finder = AddressFinder()
    @State private var active: String?
    @FocusState private var focus: String?
    @State private var locating = false
    var body: some View {
        VStack(spacing: 10) {
            HStack(spacing: 13) {
                VStack(spacing: 4) {
                    Circle().fill(Color.white).frame(width: 10, height: 10)
                    Rectangle().fill(Color(sd: 0x3A3A40)).frame(width: 2, height: 34)
                    RoundedRectangle(cornerRadius: 2).fill(Color.white).frame(width: 10, height: 10)
                }
                VStack(spacing: 0) {
                    HStack(spacing: 4) {
                        AddressInput(id: "pickup", hint: "Lieu de départ", place: pickup, finder: finder, active: $active, focus: $focus, onClear: { pickup = nil }, onDone: first)
                        Button { locate() } label: {
                            Group { if locating { ProgressView().tint(.white) } else { Image(systemName: "scope").font(.system(size: 18)).foregroundColor(.white) } }
                                .frame(width: 44, height: 44)
                        }.buttonStyle(TapStyle()).disabled(locating).accessibilityLabel("Partir de ma position")
                    }
                    RPLine()
                    AddressInput(id: "dropoff", hint: "Où allez-vous ?", place: dropoff, finder: finder, active: $active, focus: $focus, onClear: { dropoff = nil }, onDone: first)
                }
                if let close = close { CloseX { focus = nil; close() } }
            }
            .padding(.leading, 14).padding(.trailing, close == nil ? 14 : 4).padding(.vertical, plain ? 0 : 4)
            .background(RoundedRectangle(cornerRadius: 18).fill(plain ? Color.clear : Theme.card))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(plain ? Color.clear : Color(sd: 0x2F2F33), lineWidth: 1))
            if active != nil && !finder.query.isEmpty { AddressHits(finder: finder, onPick: pick) } else if let below = below { below }
        }
        .background(DragHidesKeyboard())
        .task { if let start = start { for _ in 0..<8 where focus == nil && active == nil { focus = start; try? await Task.sleep(nanoseconds: 120_000_000) } } }
    }
    private func first() { if let place = finder.results.first { pick(place) } }
    private func pick(_ place: Place) {
        let key = active
        active = nil; focus = nil; finder.clear()
        if key == "pickup" { pickup = place } else { dropoff = place }
    }
    private func locate() {
        locating = true
        Task {
            let here = await riderHere()
            if let here = here { if active == "pickup" { active = nil; focus = nil; finder.clear() }; pickup = here } else { onError("Impossible d’obtenir votre position. Autorisez la localisation.") }
            locating = false
        }
    }
}

/// Petit titre gris au-dessus d'un choix : « Jour », « Heure ».
struct RPLabel: View {
    let text: String
    var body: some View { Text(text).font(.system(size: 13.5)).foregroundColor(Theme.muted).padding(.horizontal, 2).padding(.top, 4) }
}

/// Heures et minutes en grand, à faire défiler au doigt.
struct RPHour: View {
    @Binding var date: Date
    private var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "Europe/Paris") ?? .current
        return c
    }
    private static let hours = (0..<24).map { String(format: "%02d", $0) }
    private static let minutes = stride(from: 0, to: 60, by: 5).map { String(format: "%02d", $0) }
    var body: some View {
        let now = calendar.dateComponents([.hour, .minute], from: date)
        let hour = now.hour ?? 0, minute = now.minute ?? 0
        return HStack(spacing: 4) {
            Spacer(minLength: 0)
            WheelPicker(values: RPHour.hours, index: hour, name: "Heure") { set($0, minute) }.frame(width: 96, height: 138)
            Text(":").font(.system(size: 34, weight: .bold)).foregroundColor(.white).padding(.bottom, 6)
            WheelPicker(values: RPHour.minutes, index: minute / 5, name: "Minutes") { set(hour, $0 * 5) }.frame(width: 96, height: 138)
            Spacer(minLength: 0)
        }
    }
    private func set(_ hour: Int, _ minute: Int) {
        if let next = calendar.date(bySettingHour: hour, minute: minute, second: 0, of: date) { date = next }
    }
}

private struct WheelPicker: UIViewRepresentable {
    let values: [String]
    let index: Int
    let name: String
    let onPick: (Int) -> Void
    func makeUIView(context: Context) -> WheelView { WheelView(values: values, index: index, name: name) }
    func updateUIView(_ view: WheelView, context: Context) {
        view.onPick = onPick
        view.show(index)
    }
}

/// Roulette sans fin : la valeur du milieu est grande et blanche, ses voisines petites et grises.
private final class WheelView: UIScrollView, UIScrollViewDelegate {
    var onPick: (Int) -> Void = { _ in }
    private let values: [String]
    private let row: CGFloat = 46
    private let turns = 200
    private var labels: [UILabel] = []
    private var current: Int
    private var placed = false
    private var touched = false
    private let haptic = UISelectionFeedbackGenerator()

    init(values: [String], index: Int, name: String) {
        self.values = values
        self.current = index
        super.init(frame: .zero)
        delegate = self
        showsVerticalScrollIndicator = false
        showsHorizontalScrollIndicator = false
        decelerationRate = .fast
        scrollsToTop = false
        backgroundColor = .clear
        contentInsetAdjustmentBehavior = .never
        for _ in 0..<7 {
            let label = UILabel()
            label.font = .monospacedDigitSystemFont(ofSize: 42, weight: .bold)
            label.textColor = .white
            label.textAlignment = .center
            labels.append(label)
            addSubview(label)
        }
        addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped(_:))))
        isAccessibilityElement = true
        accessibilityTraits = .adjustable
        accessibilityLabel = name
        accessibilityValue = values.indices.contains(index) ? values[index] : ""
    }
    required init?(coder: NSCoder) { fatalError("init(coder:)") }

    private var position: CGFloat { (contentOffset.y + bounds.height / 2) / row - 0.5 }
    private func offset(_ line: CGFloat) -> CGPoint { CGPoint(x: 0, y: (line + 0.5) * row - bounds.height / 2) }
    private func wrap(_ line: Int) -> Int { ((line % values.count) + values.count) % values.count }

    /// Valeur changée ailleurs (autre jour, vol choisi) : la roulette la rejoint, sauf si le doigt est dessus.
    func show(_ index: Int) {
        guard index != current, !touched else { return }
        current = index
        accessibilityValue = values[index]
        if placed { place() }
    }

    private func place() { contentOffset = offset(CGFloat(values.count * turns / 2 + current)) }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard bounds.height > 0, bounds.width > 0 else { return }
        let size = CGSize(width: bounds.width, height: row * CGFloat(values.count * turns))
        if contentSize != size { contentSize = size }
        if !placed { placed = true; place() }
        arrange()
    }

    private func arrange() {
        let at = position
        let middle = Int(at.rounded())
        for (i, label) in labels.enumerated() {
            let line = middle + i - 3
            let far = abs(CGFloat(line) - at)
            let text = values[wrap(line)]
            if label.text != text { label.text = text }
            let scale = 1 - min(far, 1) * 0.5
            label.transform = .identity
            label.frame = CGRect(x: 0, y: CGFloat(line) * row, width: bounds.width, height: row)
            label.transform = CGAffineTransform(scaleX: scale, y: scale)
            label.alpha = far < 1 ? 1 - far * 0.62 : max(0, 0.38 - (far - 1) * 0.38)
        }
        let value = wrap(middle)
        if touched, value != current {
            current = value
            accessibilityValue = values[value]
            haptic.selectionChanged()
            // Hors de la mise en page en cours.
            DispatchQueue.main.async { [weak self] in self?.onPick(value) }
        }
    }

    func scrollViewWillBeginDragging(_ scrollView: UIScrollView) { touched = true; haptic.prepare() }
    func scrollViewWillEndDragging(_ scrollView: UIScrollView, withVelocity velocity: CGPoint, targetContentOffset: UnsafeMutablePointer<CGPoint>) {
        let line = ((targetContentOffset.pointee.y + bounds.height / 2) / row - 0.5).rounded()
        targetContentOffset.pointee.y = offset(line).y
    }
    func scrollViewDidEndDragging(_ scrollView: UIScrollView, willDecelerate decelerate: Bool) { if !decelerate { stop() } }
    func scrollViewDidEndDecelerating(_ scrollView: UIScrollView) { stop() }
    func scrollViewDidEndScrollingAnimation(_ scrollView: UIScrollView) { stop() }

    /// Arrêt : la valeur est pile au milieu, et la roulette repart du centre de sa bande.
    private func stop() {
        touched = false
        place()
    }

    @objc private func tapped(_ gesture: UITapGestureRecognizer) {
        let line = Int((gesture.location(in: self).y / row).rounded(.down))
        turn(line - Int(position.rounded()))
    }
    private func turn(_ lines: Int) {
        guard lines != 0, !isDragging, !isDecelerating else { return }
        touched = true
        setContentOffset(offset(CGFloat(Int(position.rounded()) + lines)), animated: true)
    }
    override func accessibilityIncrement() { turn(1) }
    override func accessibilityDecrement() { turn(-1) }
}

/// Cinq prochains jours, puis « Autre » qui ouvre le calendrier.
struct RPDays: View {
    @Binding var date: Date
    @State private var open = false
    private var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "Europe/Paris") ?? .current
        return c
    }
    var body: some View {
        let today = calendar.startOfDay(for: Date())
        let list: [Date] = (0..<5).compactMap { calendar.date(byAdding: .day, value: $0, to: today) }
        let other = !list.contains { calendar.isDate($0, inSameDayAs: date) }
        return HStack(spacing: 7) {
            ForEach(list, id: \.self) { day in
                let on = calendar.isDate(day, inSameDayAs: date)
                Button { pick(day) } label: {
                    tile(on) {
                        small(calendar.isDateInToday(day) ? "Auj." : upperFirst(webFormat(day, "EEE")), on)
                        Text(webFormat(day, "d")).font(.system(size: 18, weight: .bold)).foregroundColor(on ? .black : .white)
                    }
                }.buttonStyle(TapStyle())
            }
            Button { open = true } label: {
                tile(other) {
                    if other {
                        small(upperFirst(webFormat(date, "MMM")), true)
                        Text(webFormat(date, "d")).font(.system(size: 18, weight: .bold)).foregroundColor(.black)
                    } else {
                        Image(systemName: "calendar").font(.system(size: 18, weight: .semibold)).foregroundColor(.white).frame(height: 22)
                        small("Autre", false)
                    }
                }
            }.buttonStyle(TapStyle()).accessibilityLabel("Choisir une autre date")
        }
        .animation(.easeOut(duration: 0.16), value: date)
        .sheet(isPresented: $open) { RPCalendar(date: date) { pick($0) } }
    }
    private func small(_ text: String, _ on: Bool) -> some View {
        Text(text).font(.system(size: 12)).foregroundColor(on ? Color(sd: 0x55585F) : Theme.muted).lineLimit(1).minimumScaleFactor(0.7)
    }
    private func tile<Content: View>(_ on: Bool, @ViewBuilder _ content: () -> Content) -> some View {
        VStack(spacing: 1) { content() }
            .frame(maxWidth: .infinity, minHeight: 62).background(RoundedRectangle(cornerRadius: 15).fill(on ? Color.white : Theme.card))
            .overlay(RoundedRectangle(cornerRadius: 15).stroke(on ? Color.clear : Color(sd: 0x2F2F33), lineWidth: 1)).contentShape(Rectangle())
    }
    /// Le jour change, l'heure reste.
    private func pick(_ day: Date) {
        let time = calendar.dateComponents([.hour, .minute], from: date)
        if let next = calendar.date(bySettingHour: time.hour ?? 8, minute: time.minute ?? 0, second: 0, of: day) { date = next }
    }
}

private struct RPCalendar: View {
    @State var date: Date
    let onPick: (Date) -> Void
    @Environment(\.presentationMode) private var presentation
    init(date: Date, onPick: @escaping (Date) -> Void) { _date = State(initialValue: max(date, Date())); self.onPick = onPick }
    var body: some View {
        NavigationView {
            ZStack(alignment: .top) {
                Theme.bg.ignoresSafeArea()
                VStack(spacing: 18) {
                    DatePicker("", selection: $date, in: Date()..., displayedComponents: .date).datePickerStyle(.graphical).labelsHidden().accentColor(Color(sd: 0x6F737C))
                        .environment(\.locale, Locale(identifier: "fr_FR")).environment(\.timeZone, TimeZone(identifier: "Europe/Paris") ?? .current)
                    RPButton(title: "Choisir le \(webFormat(date, "d MMMM"))") { onPick(date); presentation.wrappedValue.dismiss() }
                }.padding(16)
            }.sheetBar("Quel jour ?") { presentation.wrappedValue.dismiss() }
        }.preferredColorScheme(.dark)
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

/// Courses déjà lues : la page s'ouvre avec, puis se met à jour sans se voir.
final class RiderRides: ObservableObject {
    static let shared = RiderRides()
    @Published var rides: [JSON] = []
    @Published var loading = true
    private var user = ""

    @MainActor func refresh(user id: String) async throws {
        if id != user { user = id; rides = []; loading = true }
        defer { if id == user { loading = false } }
        let all = try await NativeAPI.shared.call("GET", "/rides?view=rider&limit=50").a("rides")
        guard id == user else { return }
        let fresh = all.filter { ["completed", "cancelled"].contains($0.s("status")) }
        if !(fresh as NSArray).isEqual(to: rides) { rides = fresh }
    }
}

struct RiderRidesView: View {
    @EnvironmentObject private var session: Session
    @ObservedObject private var flow = RiderFlow.shared
    @ObservedObject private var store = RiderRides.shared
    private var rides: [JSON] { store.rides }
    private var loading: Bool { store.loading && store.rides.isEmpty }
    @State private var error = ""
    @State private var openId = ""
    @State private var receipt: IdentifiedJSON?
    @State private var detail: IdentifiedJSON?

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
            try await store.refresh(user: session.user.s("id", "account")); error = ""
        } catch { if rides.isEmpty { self.error = error.localizedDescription } }
    }
}

func rideAt(_ ride: JSON) -> String { ride.s("completedAt").isEmpty ? ride.s("createdAt") : ride.s("completedAt") }
func rideDay(_ ride: JSON) -> String { webFormatIso(rideAt(ride), "EEEE d MMMM · HH:mm") }
func ridePaid(_ ride: JSON) -> Bool { ride.s("status") == "completed" || ride.o("fare").d("cancellationFee") > 0 }
func ridePrice(_ ride: JSON) -> String { euro(ride.s("status") == "completed" ? ride.o("fare").d("total") + ride.o("tip").d("amount") : ride.o("fare").d("cancellationFee")) }
func rideTrip(_ ride: JSON) -> RiderFlow.Trip { RiderFlow.Trip(pickup: RiderFlow.place(ride.o("pickup")), stops: ride.a("stops").compactMap { RiderFlow.place($0) }, dropoff: RiderFlow.place(ride.o("dropoff"))) }

/// Petite carte du trajet.
struct RideThumb: View {
    let ride: JSON
    var body: some View {
        // Sans « rideId », la carte croit que rien n'a changé et ne dessine pas le tracé.
        var offer: JSON = ["rideId": ride.s("id"), "pickup": ride.o("pickup"), "dropoff": ride.o("dropoff"), "stops": ride.a("stops")]
        if let line = ride.o("route")["geometry"] { offer["routeGeometry"] = line }
        return OfferMiniMap(offer: offer, still: true).allowsHitTesting(false).id(ride.s("id"))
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
                            ForEach(Array(r.a("stops").enumerated()), id: \.offset) { _, stop in leg("Arrêt", stop.s("address"), stop.s("arrivedAt")); RPLine() }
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
            ("Attente à la prise en charge", f.o("pickupWaiting").d("amount")), ("Arrêt ajouté", f.d("stopExtra")), ("Attente à l’arrêt", f.d("stopWaiting")), ("Remise", -f.d("discount")), ("Pourboire", ride.o("tip").d("amount")),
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
            for stop in ride.a("stops") { write("Arrêt : \(stop.s("address"))", 12) }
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
                ForEach(Array(ride.a("stops").enumerated()), id: \.offset) { _, stop in address("Arrêt", stop.s("address")); RPLine() }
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

/// Conversations du client avec l'assistance : une seule liste pour l'onglet Inbox et sa pastille.
final class RiderInbox: ObservableObject {
    static let shared = RiderInbox()
    @Published var rows: [JSON] = []
    @Published var loading = true
    @Published private var read: [String: String] = [:]
    private var user = ""
    private var key: String { "sd-rider-inbox-read:\(user)" }
    var unread: Int { rows.filter { isUnread($0) }.count }

    func isUnread(_ row: JSON) -> Bool {
        row.a("messages").last?.s("from") == "admin" && row.s("status") != "resolved" && read[row.s("id")] != row.s("updatedAt")
    }

    @MainActor func refresh(user id: String) async throws {
        if id != user { user = id; rows = []; loading = true; read = (UserDefaults.standard.dictionary(forKey: key) as? [String: String]) ?? [:] }
        let fresh = try await NativeAPI.shared.call("GET", "/users/me/support?page=0").a("requests")
        guard id == user else { return }
        // Première ouverture sur ce téléphone : les anciennes réponses ne sont pas annoncées comme nouvelles.
        if UserDefaults.standard.dictionary(forKey: key) == nil {
            var seen: [String: String] = [:]
            for row in fresh { seen[row.s("id")] = row.s("updatedAt") }
            keep(seen)
        }
        rows = fresh; loading = false
    }

    func markRead(_ row: JSON) {
        guard !row.s("id").isEmpty, read[row.s("id")] != row.s("updatedAt") else { return }
        var next = read
        next[row.s("id")] = row.s("updatedAt")
        keep(next)
    }

    func put(_ row: JSON) { rows = [row] + rows.filter { $0.s("id") != row.s("id") } }
    func drop(_ id: String) { rows.removeAll { $0.s("id") == id } }

    private func keep(_ next: [String: String]) { read = next; UserDefaults.standard.set(next, forKey: key) }
}

/// Inbox ouverte depuis une autre page.
struct SupportView: View { var body: some View { HelpDeskView() } }

/// Choisir son problème, la course concernée, puis écrire. Avec « about » ou « topic », la demande s'ouvre directement.
struct HelpDeskView: View {
    var topic: String = ""
    var about: String = ""
    var draft: String = ""
    @Environment(\.presentationMode) private var presentation
    @EnvironmentObject private var session: Session
    @ObservedObject private var inbox = RiderInbox.shared
    @State private var target: JSON?
    @State private var rides: [JSON] = []
    @State private var step = Step.home
    @State private var subject = ""
    @State private var rideText = ""
    @State private var openId = ""
    @State private var text = ""
    @State private var sending = false
    @State private var pending = ""
    @State private var error = ""
    @State private var ready = false
    private enum Step { case home, ride, write, thread }
    private let topics = [("Une course", "car"), ("Un paiement", "creditcard"), ("Objet oublié", "bag"), ("Mon compte", "person")]
    private var rows: [JSON] { inbox.rows }
    /// Conversation affichée : sa dernière réponse est lue.
    private var openRow: JSON { rows.first { $0.s("id") == openId } ?? [:] }
    private var openStamp: String { openRow.s("updatedAt") }
    private var direct: Bool { !topic.isEmpty || !about.isEmpty }

    var body: some View {
        Screen(step == .home ? "Inbox" : step == .thread ? "Votre demande" : subject, onClose: step == .home ? nil : { close() }) {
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
        .onChange(of: openStamp) { _ in inbox.markRead(openRow) }
        .alert(isPresented: Binding(get: { target != nil }, set: { if !$0 { target = nil } })) {
            let row = target ?? [:]
            return Alert(title: Text("Supprimer cette conversation ?"),
                         message: Text("Elle disparaît de votre Inbox. StrasDrive garde sa copie, et une nouvelle réponse la fera réapparaître."),
                         primaryButton: .destructive(Text("Supprimer")) { remove(row) }, secondaryButton: .cancel(Text("Annuler")))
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
        if step == .home || (direct && step == .write) { presentation.wrappedValue.dismiss(); return }
        step = .home; openId = ""; text = ""; error = ""; rideText = ""
    }

    private func rideLabel(_ ride: JSON) -> String { "\(shortAddress(ride.o("dropoff").s("address"))), \(webFormatIso(rideAt(ride), "d MMMM"))" }

    @ViewBuilder private var home: some View {
        RPTitle(text: "De quoi s’agit-il ?")
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
            ForEach(topics, id: \.0) { name, icon in
                DPTile(icon: icon, title: name) {
                    subject = name; rideText = ""; text = ""
                    step = name != "Mon compte" && !rides.isEmpty ? .ride : .write
                }
            }
        }
        if rows.isEmpty && inbox.loading && error.isEmpty { ProgressView().frame(maxWidth: .infinity) }
        if !rows.isEmpty {
            RPTitle(text: "Vos échanges")
            RPBox {
                ForEach(Array(rows.enumerated()), id: \.offset) { i, row in
                    if i > 0 { RPLine() }
                    threadRow(row).contextMenu { Button(role: .destructive) { target = row } label: { Label("Supprimer", systemImage: "trash") } }
                }
            }
        }
        Text("Pour une urgence, appelez le 17, le 15 ou le 112.").font(.system(size: 13.5)).foregroundColor(Theme.muted)
    }

    private func remove(_ row: JSON) {
        Task {
            do {
                _ = try await NativeAPI.shared.call("DELETE", "/users/me/support", body: ["id": row.s("id"), "expectedUpdatedAt": row.s("updatedAt")])
                inbox.drop(row.s("id"))
            } catch { self.error = error.localizedDescription }
        }
    }

    private func icon(_ subject: String) -> String { topics.first { subject.hasPrefix($0.0) }?.1 ?? "bubble.left.and.bubble.right" }

    private func threadRow(_ row: JSON) -> some View {
        let last = row.a("messages").last ?? [:]
        let answered = last.s("from") == "admin", closed = row.s("status") == "resolved", sent = row.b("waitingHuman")
        let state = closed ? "Terminé" : sent ? "Transmis" : answered ? "Répondu" : "En attente"
        let tint = state == "Répondu" ? Theme.ok : Theme.muted
        return Button { openId = row.s("id"); text = ""; step = .thread } label: {
            HStack(spacing: 12) {
                RPIcon(icon: icon(row.s("subject")))
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 7) {
                        Text(row.s("subject", "Demande").components(separatedBy: " — ")[0]).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white).lineLimit(1)
                        if inbox.isUnread(row) { Circle().fill(Color.white).frame(width: 8, height: 8) }
                    }
                    Text((answered ? "" : "Vous : ") + last.s("text")).font(.system(size: 13)).foregroundColor(Theme.muted).lineLimit(1)
                }.frame(maxWidth: .infinity, alignment: .leading)
                Text(state).font(.system(size: 13, weight: .semibold)).foregroundColor(tint).fixedSize()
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
        bubble(subject == "Objet oublié" ? "Décrivez l’objet et l’endroit où vous étiez assis. L’assistant automatique note tout, puis un responsable contacte votre chauffeur." : "Expliquez-nous ce qui s’est passé. L’assistant automatique vous répond tout de suite, et un responsable reprend si besoin.", "Assistant automatique", mine: false)
        waiting
        composer
    }

    @ViewBuilder private var thread: some View {
        let row = rows.first { $0.s("id") == openId } ?? [:]
        Text(row.s("subject")).font(.system(size: 15, weight: .semibold)).foregroundColor(Theme.muted)
        ForEach(Array(row.a("messages").enumerated()), id: \.offset) { _, m in
            let admin = m.s("from") == "admin"
            bubble(m.s("text"), (m.b("bot") ? "Assistant automatique · " : admin ? "Responsable StrasDrive · " : "") + webFormatIso(m.s("createdAt"), "d MMM, HH:mm"), mine: !admin)
        }
        waiting
        composer
    }

    /// Message parti mais pas encore enregistré, puis les trois points pendant que l'assistant écrit.
    @ViewBuilder private var waiting: some View {
        if !pending.isEmpty {
            bubble(pending, "Envoi", mine: true)
            if step == .write || !humanFollows(rows.first { $0.s("id") == openId } ?? [:]) {
                HStack {
                    TypingDots().padding(.horizontal, 15).padding(.vertical, 13).background(RoundedRectangle(cornerRadius: 20).fill(Color(sd: 0x1F1F23)))
                    Spacer(minLength: 50)
                }
            }
        }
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
            try await inbox.refresh(user: session.user.s("id", "account"))
        } catch { self.error = error.localizedDescription }
        if rides.isEmpty, let res = try? await NativeAPI.shared.call("GET", "/rides?view=rider&limit=10") {
            rides = res.a("rides").filter { ["completed", "cancelled"].contains($0.s("status")) }
        }
    }

    private func send() {
        let message = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !message.isEmpty, !sending else { return }
        var body: JSON = ["text": message]
        if step == .thread { body["id"] = openId } else { body["subject"] = rideText.isEmpty ? subject : "\(subject) — \(rideText)" }
        // Le message s'affiche et le champ se vide tout de suite ; l'envoi continue derrière.
        sending = true; error = ""; pending = message; text = ""
        Task { @MainActor in clearTyped(message) }
        let from = step, opened = openId
        Task {
            do {
                let res = try await NativeAPI.shared.call("POST", "/users/me/support", body: body)
                let row = res.o("thread")
                if !row.s("id").isEmpty {
                    inbox.put(row)
                    if step == from && openId == opened { openId = row.s("id"); step = .thread }
                }
            } catch {
                self.error = error.localizedDescription
                if text.isEmpty { text = message }
            }
            pending = ""; sending = false
            await load()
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
    @State private var assistant = ""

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
                RPLink(icon: "sparkles", title: "Assistant automatique", detail: assistant == "yes" ? "Accepté : Claude, d’Anthropic" : assistant == "no" ? "Refusé : une personne vous répond" : "Demandé à votre premier message") { changeAssistant() }
                RPLine()
                RPLink(icon: "square.and.arrow.down", title: "Télécharger mes données", detail: exporting ? "Préparation du fichier…" : "Un fichier à garder") { exportData() }.disabled(exporting)
                RPLine()
                RPLink(icon: "trash", title: "Supprimer mon compte", detail: "Définitif", danger: true) { closing = true }
            }
            ErrorText(message: error)
        }
        .background(links)
        .onAppear { refresh() }
        .task { if let res = try? await NativeAPI.shared.call("GET", "/users/me/assistant") { assistant = res.s("choice") } }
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

    private func changeAssistant() {
        Task {
            guard let choice = await AssistantConsent.ask() else { return }
            do { assistant = try await NativeAPI.shared.call("POST", "/users/me/assistant", body: ["choice": choice]).s("choice") } catch { self.error = error.localizedDescription }
        }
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
