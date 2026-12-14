import SwiftUI
import MapKit
import CoreLocation
import AudioToolbox
import UIKit

// MARK: - Modèle chauffeur

@MainActor
final class DriverModel: ObservableObject {
    @Published var driver: JSON = [:]
    @Published var online = false
    @Published var offer: JSON?
    @Published var ride: JSON?
    @Published var nextRide: JSON?
    @Published var busy = false
    @Published var error = ""
    @Published var loaded = false
    @Published var todayEarnings: Double = 0

    private var loop: Task<Void, Never>?
    private var lastSent: Date = .distantPast
    private var lastOfferId = ""

    func start() {
        loop?.cancel()
        NativeLocation.shared.onFix = { [weak self] loc in
            Task { @MainActor in self?.sendLocation(loc) }
        }
        loop = Task {
            var tick = 0
            while !Task.isCancelled {
                await refreshRide()
                if tick % 2 == 0 { await refreshProfile() }
                if online || ride != nil { await refreshOffer() }
                tick += 1
                try? await Task.sleep(nanoseconds: 2_500_000_000)
            }
        }
    }

    func stop() {
        loop?.cancel()
        NativeLocation.shared.onFix = nil
    }

    private func refreshProfile() async {
        if let res = try? await NativeAPI.shared.call("GET", "/drivers/me") {
            driver = res.o("driver")
            if let e = try? await NativeAPI.shared.call("GET", "/drivers/me/earnings") { todayEarnings = e.o("today").d("earnings") }
            if !busy { online = driver.b("isOnline") }
            updateTracking()
        }
        loaded = true
    }

    private func refreshRide() async {
        if let res = try? await NativeAPI.shared.call("GET", "/rides/active?view=driver") {
            ride = res["ride"] as? JSON
            nextRide = res["nextRide"] as? JSON
            updateTracking()
        }
    }

    private func refreshOffer() async {
        guard let res = try? await NativeAPI.shared.call("GET", "/drivers/offers") else { return }
        let next = res["offer"] as? JSON
        if let n = next, n.s("rideId") != lastOfferId {
            lastOfferId = n.s("rideId")
            UINotificationFeedbackGenerator().notificationOccurred(.warning)
            AudioServicesPlaySystemSound(1007)
        }
        if next == nil { lastOfferId = "" }
        offer = next
    }

    private func updateTracking() {
        if online || ride != nil {
            UIApplication.shared.isIdleTimerDisabled = true
            NativeLocation.shared.start(background: true)
        } else {
            UIApplication.shared.isIdleTimerDisabled = false
            NativeLocation.shared.stop()
        }
    }

    private func sendLocation(_ loc: CLLocation) {
        guard online || ride != nil else { return }
        if Date().timeIntervalSince(lastSent) < 3.5 { return }
        lastSent = Date()
        var body: JSON = ["lat": loc.coordinate.latitude, "lng": loc.coordinate.longitude]
        if loc.course >= 0 { body["heading"] = loc.course }
        if loc.speed >= 0 { body["speed"] = loc.speed }
        Task { _ = try? await NativeAPI.shared.call("POST", "/drivers/location", body: body) }
    }

    func setOnline(_ on: Bool) {
        busy = true; error = ""
        Task {
            do {
                var body: JSON = ["online": on]
                if on {
                    NativeLocation.shared.start(background: true)
                    guard let loc = NativeLocation.shared.last else {
                        throw NativeError(message: "Position GPS indisponible. Autorisez la localisation puis réessayez.")
                    }
                    body["location"] = ["lat": loc.coordinate.latitude, "lng": loc.coordinate.longitude,
                                        "heading": max(loc.course, 0), "speed": max(loc.speed, 0)]
                    body["securitySignals"] = NativeLocation.shared.securitySignals()
                }
                _ = try await NativeAPI.shared.call("POST", "/drivers/me/status", body: body)
                online = on
                if !on { offer = nil }
                updateTracking()
            } catch { self.error = error.localizedDescription }
            busy = false
        }
    }

    func rideAction(_ id: String, _ action: String, body: JSON = [:]) async -> Bool {
        busy = true; error = ""
        defer { busy = false }
        do {
            _ = try await NativeAPI.shared.call("POST", "/rides/\(id)/\(action)", body: body)
            if action == "complete" { ReviewPrompt.noteCompletedRide() }
            offer = nil
            await refreshRide()
            return true
        } catch {
            self.error = error.localizedDescription
            return false
        }
    }
}

// MARK: - Racine chauffeur

struct DriverRootView: View {
    @EnvironmentObject var session: Session
    @StateObject private var model = DriverModel()

    var body: some View {
        WebTabHost(tabs: [
            WebTab(title: "Accueil", icon: "gauge"), WebTab(title: "Réserv", icon: "calendar"),
            WebTab(title: "Clients", icon: "qrcode"), WebTab(title: "Trafic", icon: "point.topleft.down.curvedto.point.bottomright.up"),
            WebTab(title: "Revenus", icon: "wallet.pass"), WebTab(title: "Inbox", icon: "bubble.left.and.bubble.right"),
            WebTab(title: "Menu", icon: "line.3.horizontal"),
        ], pages: [
            AnyView(NavigationView { DriverHomeView().environmentObject(model) }.navigationViewStyle(StackNavigationViewStyle())),
            AnyView(NavigationView { ReservationsView() }.navigationViewStyle(StackNavigationViewStyle())),
            AnyView(NavigationView { PrivateClientsView() }.navigationViewStyle(StackNavigationViewStyle())),
            AnyView(NavigationView { DiscoverView() }.navigationViewStyle(StackNavigationViewStyle())),
            AnyView(NavigationView { EarningsView() }.navigationViewStyle(StackNavigationViewStyle())),
            AnyView(NavigationView { InboxView() }.navigationViewStyle(StackNavigationViewStyle())),
            AnyView(NavigationView { DriverMenuView() }.navigationViewStyle(StackNavigationViewStyle())),
        ])
        .accentColor(Theme.gold)
        .onAppear { model.start() }
        .onDisappear { model.stop() }
    }
}

// MARK: - Accueil chauffeur

struct DriverHomeView: View {
    @EnvironmentObject var model: DriverModel
    @EnvironmentObject var session: Session

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            if let ride = model.ride {
                DriverRideView(ride: ride).environmentObject(model)
            } else if let offer = model.offer {
                OfferView(offer: offer).environmentObject(model)
            } else {
                idle
            }
        }
    }

    @State private var sheet: String?

    private var idle: some View {
        ZStack {
            MapPane(pins: []).ignoresSafeArea()
            VStack(spacing: 0) {
                topCard
                Spacer()
            }
            VStack {
                Spacer()
                HStack(alignment: .bottom) {
                    VStack(spacing: 10) {
                        roundButton("lightbulb", tint: Theme.gold) { sheet = "idea" }
                        roundButton("exclamationmark.triangle", tint: Theme.gold) { sheet = "problem" }
                        Button { sheet = "sos" } label: {
                            Text("SOS").font(.system(size: 13, weight: .heavy)).foregroundColor(Color(red: 1, green: 0.35, blue: 0.4))
                                .frame(width: 46, height: 46).background(Color.black.opacity(0.78)).clipShape(Circle())
                                .overlay(Circle().stroke(Color.white.opacity(0.12), lineWidth: 1))
                        }
                    }
                    Spacer()
                    if !model.online { goButton }
                    Spacer()
                    Color.clear.frame(width: 46, height: 46)
                }
                .padding(.horizontal, 14).padding(.bottom, model.online ? 14 : 18)
                if model.online { onlineSheet }
            }
            if !model.error.isEmpty {
                VStack { Spacer(); ErrorText(message: model.error).padding(10).background(Theme.card).cornerRadius(12).padding(.bottom, 130) }
            }
        }
        .navigationBarHidden(true)
        .sheet(item: Binding(get: { sheet.map { SheetID(id: $0) } }, set: { sheet = $0?.id })) { k in
            if k.id == "sos" { SOSView() }
            else { NavigationView { SupportView() }.accentColor(Theme.gold) }
        }
    }

    private func roundButton(_ icon: String, tint: Color, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 18, weight: .regular)).foregroundColor(tint)
                .frame(width: 46, height: 46).background(Color.black.opacity(0.78)).clipShape(Circle())
                .overlay(Circle().stroke(Color.white.opacity(0.12), lineWidth: 1))
        }
    }

    private var topCard: some View {
        VStack(spacing: 8) {
            HStack(spacing: 10) {
                Text("S").font(.system(size: 18, weight: .black)).foregroundColor(Theme.gold)
                    .frame(width: 30, height: 30).background(Color.white.opacity(0.08)).clipShape(Circle())
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 6) {
                        Text("StrasDrive").font(.system(size: 16, weight: .bold)).foregroundColor(Theme.text)
                        Text("Gold").font(.system(size: 10, weight: .bold)).foregroundColor(Theme.gold)
                            .padding(.horizontal, 5).padding(.vertical, 1).overlay(RoundedRectangle(cornerRadius: 4).stroke(Theme.gold.opacity(0.6), lineWidth: 1))
                    }
                    HStack(spacing: 5) {
                        Circle().fill(model.online ? Theme.gold : Color.gray).frame(width: 6, height: 6)
                        Text(model.online ? "EN LIGNE" : "HORS LIGNE").font(.system(size: 10.5, weight: .bold)).foregroundColor(model.online ? Theme.gold : Theme.muted)
                    }
                }
                Spacer()
                NavigationLink(destination: GoldView()) { chip("sparkles") }
                NavigationLink(destination: WalletView()) { chip("banknote") }
            }
            VStack(spacing: 1) {
                Text("Aujourd’hui").font(.system(size: 13)).foregroundColor(Theme.muted)
                Text(euro(model.todayEarnings)).font(.system(size: 17, weight: .bold)).foregroundColor(Theme.text)
            }
        }
        .padding(12)
        .background(Color(red: 0.07, green: 0.07, blue: 0.075).opacity(0.94))
        .clipShape(RoundedRectangle(cornerRadius: 18))
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Theme.line, lineWidth: 1))
        .padding(.horizontal, 12).padding(.top, 8)
    }

    private func chip(_ icon: String) -> some View {
        Image(systemName: icon).font(.system(size: 15)).foregroundColor(Theme.gold)
            .frame(width: 38, height: 38).background(Theme.gold.opacity(0.10)).clipShape(Circle())
            .overlay(Circle().stroke(Theme.gold.opacity(0.5), lineWidth: 1.2))
    }

    private var goButton: some View {
        Button { model.setOnline(true) } label: {
            ZStack {
                Capsule().stroke(Theme.gold.opacity(0.35), lineWidth: 1.5).frame(width: 120, height: 84)
                Capsule().fill(Color.black.opacity(0.8)).frame(width: 104, height: 68)
                Capsule().stroke(Theme.gold, lineWidth: 2).frame(width: 104, height: 68)
                if model.busy { ProgressView() } else { Text("GO").font(.system(size: 22, weight: .heavy)).foregroundColor(Theme.gold) }
            }
        }.disabled(model.busy)
    }

    private var onlineSheet: some View {
        VStack(spacing: 10) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Vous êtes en ligne").font(.system(size: 17, weight: .semibold)).foregroundColor(Theme.text)
                    Text("En attente d’une course").font(.system(size: 13)).foregroundColor(Theme.muted)
                }
                Spacer()
            }
            if let next = model.nextRide {
                Text("Course suivante : \(next.o("pickup").s("address"))").font(.system(size: 13)).foregroundColor(Theme.gold)
            }
            Text("Prêt pour votre prochaine course").font(.system(size: 17, weight: .semibold)).foregroundColor(Theme.text).padding(.top, 6)
            Text("Vous recevez les nouvelles demandes ici. Vos clients privés peuvent voir votre position approximative tant que vous êtes en ligne.")
                .font(.system(size: 14)).foregroundColor(Theme.muted).multilineTextAlignment(.center)
            Button { model.setOnline(false) } label: {
                ZStack {
                    Circle().stroke(Color(red: 0.93, green: 0.25, blue: 0.3).opacity(0.7), lineWidth: 3).frame(width: 76, height: 76)
                    Image(systemName: "power").font(.system(size: 26, weight: .semibold)).foregroundColor(Color(red: 0.93, green: 0.25, blue: 0.3))
                }
            }.disabled(model.busy).padding(.vertical, 4)
        }
        .padding(16)
        .frame(maxWidth: .infinity)
        .background(Color(red: 0.07, green: 0.07, blue: 0.075))
        .clipShape(RoundedRectangle(cornerRadius: 22))
        .overlay(RoundedRectangle(cornerRadius: 22).stroke(Theme.line, lineWidth: 1))
        .padding(.horizontal, 8)
    }
}

struct SOSView: View {
    @Environment(\.presentationMode) private var presentation
    private let items: [(String, String, String)] = [
        ("SAMU", "Urgence médicale", "15"), ("Police / Gendarmerie", "Danger, agression, accident", "17"),
        ("Sapeurs-pompiers", "Incendie, accident, secours", "18"), ("Urgences européennes", "Tous types d’urgence", "112"),
        ("Urgence par SMS", "Personnes sourdes, malentendantes ou ne pouvant pas parler", "114"),
        ("Enfance en danger", "Enfant en danger ou en risque de l’être", "119"), ("Prévention du suicide", "Détresse psychologique", "3114"),
    ]
    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Text("SOS — Urgences en France").font(.system(size: 18, weight: .bold)).foregroundColor(Theme.text)
                        Spacer()
                        Button { presentation.wrappedValue.dismiss() } label: {
                            Image(systemName: "xmark").foregroundColor(Theme.text).frame(width: 34, height: 34).background(Color.white.opacity(0.1)).clipShape(Circle())
                        }
                    }
                    Text("Mode discret. StrasDrive n’avertit pas le passager lorsque vous utilisez ces raccourcis d’urgence. StrasDrive ne contacte pas les secours à votre place. Pour votre sécurité, arrêtez-vous dès que possible dans un endroit sûr.")
                        .font(.system(size: 13.5)).foregroundColor(Theme.muted)
                    ForEach(items, id: \.2) { item in
                        Button {
                            if let url = URL(string: "tel://\(item.2)") { UIApplication.shared.open(url) }
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(item.0).font(.system(size: 15, weight: .bold)).foregroundColor(Theme.text)
                                    Text(item.1).font(.system(size: 12)).foregroundColor(Theme.muted).multilineTextAlignment(.leading)
                                }
                                Spacer()
                                Text(item.2).font(.system(size: 24, weight: .bold)).foregroundColor(Theme.gold)
                            }
                            .padding(12).background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 12))
                            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.line, lineWidth: 1))
                        }
                    }
                }.padding(16)
            }
        }
    }
}

// MARK: - Offre

struct OfferView: View {
    @EnvironmentObject var model: DriverModel
    let offer: JSON
    @State private var remaining: Int = 0
    private let timer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                Card {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text("Nouvelle course").font(.system(size: 22, weight: .bold)).foregroundColor(Theme.text)
                            Spacer()
                            Text("\(remaining) s").font(.system(size: 20, weight: .bold, design: .monospaced)).foregroundColor(Theme.gold)
                        }
                        Text(euro(offer.d("earnings"))).font(.system(size: 36, weight: .bold)).foregroundColor(Theme.gold)
                        Row(title: "Passager", value: offer.o("rider").s("name", "Passager"))
                        Row(title: "Approche", value: "\(offer.i("etaMinutes")) min · \(kmLabel(offer.d("distanceToPickupMeters")))")
                        Row(title: "Trajet", value: "\(kmLabel(offer.d("distanceMeters"))) · \(minutesLabel(offer.d("durationSeconds")))")
                    }
                }
                Card {
                    VStack(alignment: .leading, spacing: 10) {
                        Row(title: "Départ", value: offer.o("pickup").s("address"))
                        Row(title: "Arrivée", value: offer.o("dropoff").s("address"))
                    }
                }
                ErrorText(message: model.error)
                Button {
                    Task { _ = await model.rideAction(offer.s("rideId"), "accept") }
                } label: { if model.busy { ProgressView() } else { Text("Accepter") } }
                    .buttonStyle(GoldButtonStyle()).disabled(model.busy)
                Button {
                    Task { _ = await model.rideAction(offer.s("rideId"), "decline") }
                } label: { Text("Refuser") }
                    .buttonStyle(GoldButtonStyle(filled: false, danger: true)).disabled(model.busy)
            }.padding(14)
        }
        .onAppear { remaining = max(0, offer.i("expiresInSeconds")) }
        .onReceive(timer) { _ in if remaining > 0 { remaining -= 1 } }
    }
}

// MARK: - Course en cours (chauffeur)

struct DriverRideView: View {
    @EnvironmentObject var model: DriverModel
    let ride: JSON
    @State private var pin = ""
    @State private var showChat = false
    @State private var confirmCancel = false
    @State private var guideError = ""

    private var status: String { ride.s("status") }
    private var id: String { ride.s("id") }

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                MapPane(pins: pins).frame(height: 220).clipShape(RoundedRectangle(cornerRadius: 18))
                Card {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(title).font(.system(size: 22, weight: .bold)).foregroundColor(Theme.text)
                        Row(title: "Passager", value: ride.o("rider").s("name", "Passager"))
                        Row(title: status == "in_progress" ? "Destination" : "Prise en charge",
                            value: status == "in_progress" ? ride.o("dropoff").s("address") : ride.o("pickup").s("address"))
                        Row(title: "Gains estimés", value: euro(ride.o("fare").d("driverEarnings")))
                    }
                }
                Button {
                    guideError = ""
                    NativeGuidance.shared.begin(ride: ride) { guideError = $0 ?? "" }
                } label: { Label("Ouvrir le guidage GPS", systemImage: "location.north.fill") }
                    .buttonStyle(GoldButtonStyle())
                ErrorText(message: guideError)
                Button { WebFallback.open("/driver/dashboard") } label: { Text("Guidage version web (secours)") }
                    .buttonStyle(GoldButtonStyle(filled: false))
                if !ride.o("rider").s("phone").isEmpty {
                    Button {
                        let digits = ride.o("rider").s("phone").filter { "+0123456789".contains($0) }
                        if let url = URL(string: "tel://\(digits)") { UIApplication.shared.open(url) }
                    } label: { Label("Appeler le passager", systemImage: "phone.fill") }
                        .buttonStyle(GoldButtonStyle(filled: false))
                }
                Button { showChat = true } label: { Label("Messages", systemImage: "message.fill") }
                    .buttonStyle(GoldButtonStyle(filled: false))
                ErrorText(message: model.error)
                primaryAction
                if status != "in_progress" {
                    Button { confirmCancel = true } label: { Text("Annuler la course") }
                        .buttonStyle(GoldButtonStyle(filled: false, danger: true))
                }
            }.padding(14)
        }
        .sheet(isPresented: $showChat) { ChatView(rideId: id, me: "driver") }
        .alert(isPresented: $confirmCancel) {
            Alert(title: Text("Annuler la course ?"), message: Text("Le passager sera prévenu et la course relancée."),
                  primaryButton: .destructive(Text("Annuler la course")) {
                      Task { _ = await model.rideAction(id, "cancel", body: ["reason": "Annulation par le chauffeur"]) }
                  }, secondaryButton: .cancel(Text("Retour")))
        }
    }

    private var title: String {
        switch status {
        case "accepted": return "En route vers le passager"
        case "arrived": return "Arrivé chez le passager"
        case "in_progress": return "Course en cours"
        default: return "Course"
        }
    }

    @ViewBuilder private var primaryAction: some View {
        if status == "accepted" {
            Button { Task { _ = await model.rideAction(id, "arrive") } } label: { Text("Je suis arrivé") }
                .buttonStyle(GoldButtonStyle()).disabled(model.busy)
        } else if status == "arrived" {
            Field(title: "Code PIN du passager", text: $pin, keyboard: .numberPad)
            Button {
                Task { if await model.rideAction(id, "start", body: ["pin": pin]) { pin = "" } }
            } label: { Text("Démarrer la course") }
                .buttonStyle(GoldButtonStyle()).disabled(model.busy || pin.count < 4)
        } else if status == "in_progress" {
            Button { Task { _ = await model.rideAction(id, "complete") } } label: { Text("Terminer la course") }
                .buttonStyle(GoldButtonStyle()).disabled(model.busy)
        }
    }

    private var pins: [MapPin] {
        var out: [MapPin] = []
        let target = status == "in_progress" ? ride.o("dropoff") : ride.o("pickup")
        if target.has("lat") {
            out.append(MapPin(title: status == "in_progress" ? "Arrivée" : "Passager",
                              coordinate: CLLocationCoordinate2D(latitude: target.d("lat"), longitude: target.d("lng")), tint: .systemYellow))
        }
        return out
    }
}

// MARK: - Réservations

struct ReservationsView: View {
    @State private var pending: [JSON] = []
    @State private var accepted: [JSON] = []
    @State private var loading = true
    @State private var error = ""

    var body: some View {
        Screen("Réservations") {
            ErrorText(message: error)
            if loading { ProgressView() }
            Text("Acceptées").font(.system(size: 18, weight: .bold)).foregroundColor(Theme.text)
            if accepted.isEmpty && !loading { Text("Aucune réservation acceptée.").foregroundColor(Theme.muted) }
            ForEach(Array(accepted.enumerated()), id: \.offset) { _, r in
                card(r) {
                    Button { act("/drivers/me/accepted-reservations/cancel", r.s("id")) } label: { Text("Me retirer") }
                        .buttonStyle(GoldButtonStyle(filled: false, danger: true))
                }
            }
            Text("Disponibles").font(.system(size: 18, weight: .bold)).foregroundColor(Theme.text).padding(.top, 8)
            if pending.isEmpty && !loading { Text("Aucune réservation disponible.").foregroundColor(Theme.muted) }
            ForEach(Array(pending.enumerated()), id: \.offset) { _, r in
                card(r) {
                    Button { act("/drivers/me/advance-reservations/accept", r.s("id")) } label: { Text("Accepter") }
                        .buttonStyle(GoldButtonStyle())
                }
            }
        }
        .onAppear { load() }
    }

    private func card<Content: View>(_ r: JSON, @ViewBuilder _ actions: () -> Content) -> some View {
        Card {
            VStack(alignment: .leading, spacing: 8) {
                Text(shortDate(r.s("scheduled_at"))).font(.system(size: 16, weight: .bold)).foregroundColor(Theme.gold)
                Text(r.s("pickup_address")).foregroundColor(Theme.text).font(.system(size: 15))
                Text("→ \(r.s("dropoff_address"))").foregroundColor(Theme.text).font(.system(size: 15))
                if r.has("estimated_price") { Text(euro(r.d("estimated_price"))).foregroundColor(Theme.muted) }
                actions()
            }
        }
    }

    private func load() {
        Task {
            do {
                let a = try await NativeAPI.shared.call("GET", "/drivers/me/accepted-reservations")
                accepted = a.a("reservations")
                NativePush.scheduleReminders(accepted)
                let p = try await NativeAPI.shared.call("GET", "/drivers/me/advance-reservations")
                pending = p.a("reservations").isEmpty ? p.a("requests") : p.a("reservations")
            } catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func act(_ path: String, _ id: String) {
        Task {
            do { _ = try await NativeAPI.shared.call("POST", path, body: ["id": id]); load() }
            catch { self.error = error.localizedDescription }
        }
    }
}

// MARK: - Revenus

struct EarningsView: View {
    @State private var data: JSON = [:]
    @State private var loading = true
    @State private var error = ""

    private func tile(_ value: String, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(value).font(.system(size: 24, weight: .bold)).foregroundColor(Theme.text)
            Text(label).font(.system(size: 12.5)).foregroundColor(Theme.muted)
        }
        .padding(14).frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.line, lineWidth: 1))
    }

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text("Revenus").font(.system(size: 30, weight: .bold)).foregroundColor(Theme.text).padding(.top, 6)
                    ErrorText(message: error)
                    if loading { ProgressView() }
                    let week = data.o("week")
                    Card {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("AUJOURD’HUI").font(.system(size: 12, weight: .bold)).tracking(1).foregroundColor(Theme.muted)
                            Text(euro(data.o("today").d("earnings"))).font(.system(size: 40, weight: .bold)).foregroundColor(Theme.text)
                            HStack {
                                Text("Cette semaine").foregroundColor(Theme.muted)
                                Spacer()
                                Text(euro(week.d("earnings", week.d("total")))).foregroundColor(Theme.gold).font(.system(size: 15, weight: .bold))
                            }.font(.system(size: 14))
                        }
                    }
                    HStack(spacing: 10) {
                        tile("\(data.o("stats").i("totalTrips"))", "Courses")
                        tile(String(format: "%.2f", data.o("stats").d("rating", 5)), "Note chauffeur")
                    }
                    ForEach(Array(week.a("byDay").enumerated()), id: \.offset) { _, day in
                        HStack {
                            Text(day.s("_id")).foregroundColor(Theme.muted)
                            Spacer()
                            Text(euro(day.d("earnings"))).foregroundColor(Theme.text).font(.system(size: 15, weight: .semibold))
                        }.font(.system(size: 14)).padding(.horizontal, 6)
                    }
                    Text("COURSES DU JOUR").font(.system(size: 13, weight: .bold)).tracking(1).foregroundColor(Theme.muted).padding(.top, 8)
                    ForEach(Array(data.a("recentRides").enumerated()), id: \.offset) { _, r in
                        Card {
                            VStack(alignment: .leading, spacing: 8) {
                                HStack {
                                    Text("Terminée").font(.system(size: 11.5, weight: .bold)).foregroundColor(Theme.ok)
                                        .padding(.horizontal, 9).padding(.vertical, 3).background(Theme.ok.opacity(0.15)).clipShape(Capsule())
                                    Spacer()
                                }
                                Text(r.o("pickup").s("address")).foregroundColor(Theme.text).font(.system(size: 14.5)).lineLimit(2)
                                Text(r.o("dropoff").s("address")).foregroundColor(Theme.text).font(.system(size: 14.5)).lineLimit(2)
                                HStack {
                                    Text("Vous avez gagné").foregroundColor(Theme.muted).font(.system(size: 13))
                                    Spacer()
                                    Text("+" + euro(r.o("fare").d("driverEarnings"))).foregroundColor(Theme.gold).font(.system(size: 15, weight: .bold))
                                }
                            }
                        }
                    }
                    HStack {
                        Text("Solde").foregroundColor(Theme.text)
                        Spacer()
                        Text(euro(data.o("wallet").d("balance"))).foregroundColor(Theme.gold).font(.system(size: 17, weight: .bold))
                    }
                    .font(.system(size: 16, weight: .semibold)).padding(16).background(Theme.card)
                    .clipShape(RoundedRectangle(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.line, lineWidth: 1))
                    NavigationLink(destination: RidesListView(view: "driver")) { Text("Historique complet") }
                        .buttonStyle(GoldButtonStyle(filled: false))
                }
                .padding(.horizontal, 16).padding(.bottom, 24)
            }
        }
        .navigationBarHidden(true)
        .onAppear {
            Task {
                do { data = try await NativeAPI.shared.call("GET", "/drivers/me/earnings") }
                catch { self.error = error.localizedDescription }
                loading = false
            }
        }
    }
}

// MARK: - Menu chauffeur

struct DriverMenuView: View {
    @EnvironmentObject var session: Session
    @State private var legal: WebPage?
    @State private var confirmSignOut = false

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text("Menu").font(.system(size: 30, weight: .bold)).foregroundColor(Theme.text).padding(.top, 6)
                    Card {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(session.name.isEmpty ? "Chauffeur" : session.name).font(.system(size: 22, weight: .bold)).foregroundColor(Theme.text)
                            Text(session.user.s("email")).foregroundColor(Theme.muted)
                            Text("★ \(String(format: "%.1f", session.user.o("rating").d("average", 5)))").foregroundColor(Theme.gold)
                        }
                    }
                    LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
                        tile(WalletView(), "creditcard", "Portefeuille & Virements", "Solde et retraits automatiques")
                        tile(DriverPrefsView(), "slider.horizontal.3", "Préférences de course", "Espèces, note min, GPS")
                        tile(WaybillView(), "doc.badge.checkmark", "Feuille de route VTC", "Registre officiel de la journée")
                        tile(GoldView(), "crown", "StrasDrive Gold", "Gérer mon abonnement")
                        tile(DocumentsView(), "doc.text", "Véhicule & Documents", "Gérer l’agrément et l’assurance")
                        tile(ProfileView(), "person", "Mon profil", "Informations du compte")
                        tile(RatingsView(), "star", "Mes notes", "Avis des passagers")
                        tile(RoadAlertsView(), "exclamationmark.triangle", "Alertes routières", "Police et radars")
                        tile(DestinationModeView(), "location", "Mode destination", "Courses vers ma direction")
                        tile(VehicleView(), "car", "Mon véhicule", "Modèle, plaque, couleur")
                    }
                    Text("ASSISTANCE & LÉGAL").font(.system(size: 13, weight: .bold)).tracking(1).foregroundColor(Theme.text).padding(.top, 14)
                    VStack(spacing: 0) {
                        NavigationLink(destination: SupportView()) { listRow("questionmark.circle", "Assistance StrasDrive", "Discuter avec l’équipe de régulation") }
                        Divider().background(Theme.line)
                        Button { legal = WebPage(url: URL(string: "https://strasdrive.fr/terms")!) } label: {
                            listRow("checkmark.shield", "Sécurité & Charte", "Conseils et respect de la législation")
                        }
                    }
                    .background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 18))
                    .overlay(RoundedRectangle(cornerRadius: 18).stroke(Theme.line, lineWidth: 1))
                    if session.isAdmin { Button { WebFallback.open("/admin") } label: { Text("Administration") }.buttonStyle(GoldButtonStyle(filled: false)) }
                    Button { session.setDriverMode(false) } label: { Text("Passer en mode passager") }
                        .buttonStyle(GoldButtonStyle(filled: false))
                    Button { confirmSignOut = true } label: { Label("Se déconnecter", systemImage: "rectangle.portrait.and.arrow.right") }
                        .buttonStyle(GoldButtonStyle(filled: false, danger: true)).padding(.top, 6)
                }
                .padding(.horizontal, 16).padding(.bottom, 24)
            }
        }
        .navigationBarHidden(true)
        .sheet(item: $legal) { page in SafariView(url: page.url) }
        .alert(isPresented: $confirmSignOut) {
            Alert(title: Text("Se déconnecter ?"), primaryButton: .destructive(Text("Se déconnecter")) { session.signOut() }, secondaryButton: .cancel(Text("Annuler")))
        }
    }

    private func tile<D: View>(_ destination: D, _ icon: String, _ title: String, _ subtitle: String) -> some View {
        NavigationLink(destination: destination) {
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .top) {
                    Image(systemName: icon).font(.system(size: 20)).foregroundColor(Theme.gold)
                        .frame(width: 46, height: 46).background(Theme.gold.opacity(0.10)).clipShape(RoundedRectangle(cornerRadius: 12))
                    Spacer()
                    Image(systemName: "chevron.right").font(.system(size: 12)).foregroundColor(Theme.muted)
                }
                Text(title).font(.system(size: 15.5, weight: .semibold)).foregroundColor(Theme.text).multilineTextAlignment(.leading)
                Text(subtitle).font(.system(size: 12.5)).foregroundColor(Theme.muted).multilineTextAlignment(.leading)
                Spacer(minLength: 0)
            }
            .padding(14)
            .frame(maxWidth: .infinity, minHeight: 150, alignment: .topLeading)
            .background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 18))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(Theme.line, lineWidth: 1))
        }
    }

    private func listRow(_ icon: String, _ title: String, _ subtitle: String) -> some View {
        HStack(spacing: 12) {
            Image(systemName: icon).foregroundColor(Theme.gold).frame(width: 28)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.system(size: 15.5, weight: .semibold)).foregroundColor(Theme.text)
                Text(subtitle).font(.system(size: 12.5)).foregroundColor(Theme.muted)
            }
            Spacer()
            Image(systemName: "chevron.right").font(.system(size: 12)).foregroundColor(Theme.muted)
        }.padding(14)
    }
}


struct InboxView: View {
    @State private var items: [JSON] = []
    @State private var loading = true
    @State private var error = ""

    var body: some View {
        Screen("Assistance") {
            ErrorText(message: error)
            if loading { ProgressView() }
            if !loading && items.isEmpty { Text("Aucun message.").foregroundColor(Theme.muted) }
            ForEach(Array(items.enumerated()), id: \.offset) { _, m in
                Card {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(m.s("subject", m.s("title", "Message"))).font(.system(size: 16, weight: .bold)).foregroundColor(Theme.text)
                        Text(m.s("message", m.s("body", m.s("text")))).foregroundColor(Theme.muted).font(.system(size: 14))
                        if m.has("created_at") { Text(shortDate(m.s("created_at"))).foregroundColor(Theme.muted).font(.system(size: 12)) }
                    }
                }
            }
        }
        .onAppear {
            Task {
                do {
                    let res = try await NativeAPI.shared.call("GET", "/drivers/me/inbox")
                    items = res.a("messages").isEmpty ? res.a("items") : res.a("messages")
                } catch { self.error = error.localizedDescription }
                loading = false
            }
        }
    }
}
