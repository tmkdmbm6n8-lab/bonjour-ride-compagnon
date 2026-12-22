
import SwiftUI
import MapKit
import MapboxMaps
import CoreLocation
import AudioToolbox
import UIKit
import UIKit.UIGestureRecognizerSubclass

// MARK: - Modèle chauffeur

@MainActor
final class DriverModel: ObservableObject {
    @Published var driver: JSON = [:]
    @Published var online = false
    @Published var offer: JSON?
    /// Réservation à l'avance proposée (comme sur le site : /api/drivers/me/advance-reservations).
    @Published var reservation: JSON?
    @Published var ride: JSON?
    @Published var nextRide: JSON?
    @Published var busy = false
    @Published var error = ""
    /// Passage en ligne refusé : la localisation n'est pas sur « Toujours ».
    @Published var needsAlwaysLocation = false
    @Published var loaded = false
    @Published var todayEarnings: Double = 0
    @Published var lastRideEarnings: Double = 0
    /// Solde du portefeuille chauffeur (négatif = somme due à StrasDrive). nil tant qu'il n'est pas connu.
    @Published var walletBalance: Double?
    @Published var toggling: String?

    private var loop: Task<Void, Never>?
    private var lastSent: Date = .distantPast
    private var lastPoint: CLLocation?
    private var lastOfferId = ""
    private var stopRing: (() -> Void)?
    private var lastOfferWasMine = false
    private var reservationRing: (() -> Void)?
    private static let handledKey = "strasdrive.native.handledReservations"
    /// Réservations déjà acceptées, refusées ou expirées sur ce téléphone : elles ne sonnent plus.
    private var handledReservations: [String] = (UserDefaults.standard.array(forKey: DriverModel.handledKey) as? [String]) ?? []
    /// Change à chaque passage en ligne / hors ligne : une lecture du profil partie avant ne doit pas écraser le nouvel état.
    private var statusVersion = 0

    private var endObserver: NSObjectProtocol?

    func start() {
        loop?.cancel()
        if endObserver == nil {
            // Fin de course signalée par le guidage : l'accueil oublie la course tout de suite et se met à jour.
            endObserver = NotificationCenter.default.addObserver(forName: .strasDriveRideEnded, object: nil, queue: .main) { [weak self] _ in
                Task { @MainActor in
                    self?.ride = nil
                    self?.nextRide = nil
                    await self?.refreshRide()
                }
            }
        }
        NativeLocation.shared.onFix = { [weak self] loc in
            Task { @MainActor in self?.sendLocation(loc) }
        }
        NativeLive.shared.start()
        loop = Task {
            var tick = 0
            var profileAt = Date.distantPast
            while !Task.isCancelled {
                await refreshRide()
                // Course en cours : le chargement reste affiché jusqu'à la carte du guidage, sans passer par l'accueil.
                if tick == 0 {
                    if ["accepted", "arrived", "in_progress"].contains(ride?.s("status") ?? "") { StartupCover.shared.advance(to: 0.7) }
                    else { StartupCover.shared.finish() }
                }
                // Profil, solde et gains : toutes les 5 s sans canal temps réel, toutes les 2 min avec.
                if Date().timeIntervalSince(profileAt) >= (NativeLive.shared.ready ? 120 : 5) {
                    profileAt = Date()
                    await refreshProfile()
                }
                if tick % 4 == 0 {
                    AppLog.log("chauffeur en ligne=\(online) course=\(ride?.s("id") ?? "aucune") statut=\(ride?.s("status") ?? "-") offre=\(offer?.s("rideId") ?? "aucune")")
                }
                if online || ride != nil { await refreshOffer() }
                if online && ride == nil && offer == nil { await refreshReservation() } else if reservation != nil { clearReservation() }
                tick += 1
                // Le serveur réveille l'appli dès qu'une offre ou la course change ; sinon vérification
                // à l'échéance de l'offre affichée, ou de secours (voir NativeLive.nextDelay).
                let live = NativeLive.shared
                await live.waitFor(live.nextDelay(view: "driver", status: ride?.s("status"), nextAt: offer.flatMap { isoDate($0.s("expiresAt")) }))
            }
        }
    }

    func stop() {
        loop?.cancel()
        NativeLocation.shared.onFix = nil
    }

    private func refreshProfile() async {
        let version = statusVersion
        if let res = try? await NativeAPI.shared.call("GET", "/drivers/me") {
            var fresh = res.o("driver")
            // Réponse partie avant un changement d'état : on garde l'état que l'on vient d'enregistrer.
            if version != statusVersion || busy { fresh["isOnline"] = online }
            driver = fresh
            if let me = try? await NativeAPI.shared.call("GET", "/users/me"), let wallet = me.o("user").o("wallet")["balance"] ?? me.o("wallet")["balance"] {
                walletBalance = (wallet as? NSNumber)?.doubleValue ?? Double("\(wallet)")
            }
            if let e = try? await NativeAPI.shared.call("GET", "/drivers/me/earnings") {
                todayEarnings = e.o("today").d("earnings")
                lastRideEarnings = (e.a("recentRides").first ?? [:]).o("fare").d("driverEarnings")
            }
            if !busy && version == statusVersion { online = driver.b("isOnline") }
            updateTracking()
        }
        loaded = true
    }

    func reloadProfile() { Task { await refreshProfile() } }

    /// StrasDrive Pet : ajoute ou retire la gamme « pet » des gammes acceptées.
    func togglePet() {
        guard toggling == nil else { return }
        if driver.s("vehicleClass") == "pet" { error = "StrasDrive Pet est votre gamme principale."; return }
        var classes = (driver["acceptsClasses"] as? [String]) ?? []
        if classes.contains("pet") { classes.removeAll { $0 == "pet" } } else { classes.append("pet") }
        save("pet", "/drivers/me/classes", ["acceptsClasses": classes])
    }

    /// Courses en espèces : accepte ou refuse.
    func toggleCash() {
        guard toggling == nil else { return }
        let current = (driver.o("tripPrefs")["acceptCash"] as? Bool) ?? true
        save("cash", "/drivers/me/preferences", ["tripPrefs": ["acceptCash": !current]])
    }

    private func save(_ key: String, _ path: String, _ body: JSON) {
        toggling = key; error = ""
        Task {
            do {
                let res = try await NativeAPI.shared.call("PATCH", path, body: body)
                if res.has("driver") { driver = res.o("driver") }
            } catch { self.error = error.localizedDescription }
            toggling = nil
        }
    }

    private func refreshRide() async {
        if let res = try? await NativeAPI.shared.call("GET", "/rides/active?view=driver") {
            ride = res["ride"] as? JSON
            nextRide = res["nextRide"] as? JSON
            if let ride { await MainActor.run { CallCenter.shared.inspect(ride, me: "driver") } }
            updateTracking()
        }
    }

    private func refreshOffer() async {
        let res: JSON
        do { res = try await NativeAPI.shared.call("GET", "/drivers/offers") } catch {
            AppLog.log("ERREUR lecture des offres : \(error.localizedDescription)", level: "error")
            return
        }
        if let n = res["offer"] as? JSON, n.s("rideId") != lastOfferId { AppLog.log("nouvelle offre reçue : \(n.s("rideId"))") }
        let next = res["offer"] as? JSON
        if let n = next, n.s("rideId") != lastOfferId {
            lastOfferId = n.s("rideId")
            stopRing?()
            let kind = n.s("rideId").isEmpty ? "reservation-offer" : (n.s("phase") == "destination" ? "destination-offer" : "offer")
            stopRing = NativeSound.ring(kind)
        }
        if next == nil {
            if !lastOfferId.isEmpty { stopRing?(); stopRing = nil; if lastOfferWasMine == false { NativeSound.play("cancelled") } }
            lastOfferId = ""; lastOfferWasMine = false
        }
        offer = next
    }

    private func refreshReservation() async {
        guard let res = try? await NativeAPI.shared.call("GET", "/drivers/me/advance-reservations") else { return }
        guard online, ride == nil, offer == nil else { return }
        let list = res.a("reservations")
        if let current = reservation, list.contains(where: { $0.s("id") == current.s("id") }) { return }
        if let next = list.first(where: { !handledReservations.contains($0.s("id")) }) {
            var r = next
            r["deadline"] = Date().addingTimeInterval(45).timeIntervalSince1970
            reservationRing?()
            reservationRing = NativeSound.ring("reservation-offer")
            AppLog.log("réservation proposée \(r.s("id"))")
            reservation = r
        } else if reservation != nil {
            clearReservation()
        }
    }

    private func clearReservation() {
        reservationRing?(); reservationRing = nil
        reservation = nil
    }

    private func rememberReservation(_ id: String) {
        guard !id.isEmpty, !handledReservations.contains(id) else { return }
        handledReservations.append(id)
        if handledReservations.count > 250 { handledReservations.removeFirst(handledReservations.count - 250) }
        UserDefaults.standard.set(handledReservations, forKey: Self.handledKey)
    }

    /// Refus (ou délai écoulé) : la réservation reste ouverte aux autres chauffeurs, elle ne sonne plus ici.
    func dismissReservation(expired: Bool = false) {
        guard let r = reservation else { return }
        rememberReservation(r.s("id"))
        clearReservation()
        if !expired { NativeSound.play("offer-dismissed") }
    }

    func acceptReservation() async {
        guard let r = reservation else { return }
        AppLog.log("acceptation réservation \(r.s("id"))")
        busy = true; error = ""
        defer { busy = false }
        do {
            _ = try await NativeAPI.shared.call("POST", "/drivers/me/advance-reservations/accept", body: ["id": r.s("id")])
            rememberReservation(r.s("id"))
            clearReservation()
            NativeSound.play("offer-accepted")
        } catch {
            self.error = error.localizedDescription
            rememberReservation(r.s("id"))
            clearReservation()
        }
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
        // Toutes les 5 s en course ; sinon toutes les 30 s ou après 300 m (comme Uber, voir src/lib/live-poll.js).
        let elapsed = Date().timeIntervalSince(lastSent)
        let moved = lastPoint.map { loc.distance(from: $0) } ?? .greatestFiniteMagnitude
        let due = ride != nil ? elapsed >= 5 : (elapsed >= 30 || moved >= 300)
        if !due { return }
        lastSent = Date()
        lastPoint = loc
        var body: JSON = ["lat": loc.coordinate.latitude, "lng": loc.coordinate.longitude]
        if loc.course >= 0 { body["heading"] = loc.course }
        if loc.speed >= 0 { body["speed"] = loc.speed }
        Task { _ = try? await NativeAPI.shared.call("POST", "/drivers/location", body: body) }
    }

    func setOnline(_ on: Bool) {
        guard !busy else { return }
        busy = true; error = ""
        statusVersion += 1
        Task {
            do {
                var body: JSON = ["online": on]
                if on {
                    // Égalité entre chauffeurs : en ligne seulement si la position part aussi appli en arrière-plan.
                    guard await NativeLocation.shared.ensureAlways() else {
                        needsAlwaysLocation = true
                        throw NativeError(message: "Autorisez la localisation « Toujours » pour passer en ligne.")
                    }
                    NativeLocation.shared.start(background: true)
                    guard let loc = NativeLocation.shared.last else {
                        throw NativeError(message: "Position GPS indisponible. Autorisez la localisation puis réessayez.")
                    }
                    body["location"] = ["lat": loc.coordinate.latitude, "lng": loc.coordinate.longitude,
                                        "heading": max(loc.course, 0), "speed": max(loc.speed, 0)]
                    body["securitySignals"] = NativeLocation.shared.securitySignals()
                }
                _ = try await NativeAPI.shared.call("POST", "/drivers/me/status", body: body)
                statusVersion += 1
                online = on
                driver["isOnline"] = on
                NativeSound.play(on ? "driver-online" : "driver-offline")
                if !on { offer = nil; stopRing?(); stopRing = nil; clearReservation() }
                updateTracking()
            } catch { self.error = error.localizedDescription }
            busy = false
        }
    }

    func rideAction(_ id: String, _ action: String, body: JSON = [:]) async -> Bool {
        AppLog.log("action course \(action) (course \(id))")
        busy = true; error = ""
        defer { busy = false }
        do {
            _ = try await NativeAPI.shared.call("POST", "/rides/\(id)/\(action)", body: body)
            if action == "complete" { ReviewPrompt.noteCompletedRide(); NativeSound.play("completed") }
            if action == "accept" || action == "decline" {
                stopRing?(); stopRing = nil; lastOfferWasMine = true
                NativeSound.play(action == "accept" ? "offer-accepted" : "offer-dismissed")
            }
            offer = nil
            await refreshRide()
            return true
        } catch {
            self.error = error.localizedDescription
            AppLog.log("action \(action) refusée : \(error.localizedDescription)", level: "error")
            return false
        }
    }
}

// MARK: - Racine chauffeur

struct DriverRootView: View {
    @EnvironmentObject var session: Session
    @StateObject private var model = DriverModel()
    @State private var tab = 0

    var body: some View {
        // Mêmes onglets que le site (Accueil, Réserv, Clients, Trafic, Revenus, Inbox, Menu).
        SDTabHost(
            tabs: [
                SDTab(title: "Accueil", icon: "gauge"), SDTab(title: "Réserv", icon: "calendar"),
                SDTab(title: "Clients", icon: "qrcode"), SDTab(title: "Trafic", icon: "point.topleft.down.curvedto.point.bottomright.up"),
                SDTab(title: "Revenus", icon: "wallet.pass"), SDTab(title: "Inbox", icon: "bubble.left.and.bubble.right"),
                SDTab(title: "Menu", icon: "line.3.horizontal"),
            ],
            rider: false,
            pages: [
                AnyView(DriverHomeView().environmentObject(model)),
                AnyView(WebDriverReservationsView()),
                AnyView(WebPrivateClientsView()),
                AnyView(WebTrafficView()),
                AnyView(WebEarningsView()),
                AnyView(WebInboxView()),
                AnyView(WebDriverMenuView(onInbox: { tab = 5 })),
            ],
            selected: $tab
        )
        .accentColor(Theme.gold)
        .onAppear { model.start() }
        .alert("Localisation « Toujours » requise", isPresented: $model.needsAlwaysLocation) {
            Button("Ouvrir les réglages") {
                if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
            }
            Button("Plus tard", role: .cancel) {}
        } message: {
            Text("Pour recevoir les courses comme les autres chauffeurs, même appli en arrière-plan, choisissez Réglages › StrasDrive › Position › Toujours, puis repassez en ligne.")
        }
        // Pas d'arrêt quand l'écran disparaît : pendant le guidage (écran natif masqué), la position doit
        // continuer d'être envoyée et les nouvelles courses vérifiées ; sinon plus rien n'arrive après une course.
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
            } else if let reservation = model.reservation {
                ReservationOfferView(reservation: reservation).environmentObject(model).id(reservation.s("id"))
            } else {
                idle
            }
        }
    }

    private var idle: some View { DriverIdleView().environmentObject(model) }
}

struct SOSView: View {
    var onClose: (() -> Void)? = nil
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
                        Button { if let close = onClose { close() } else { presentation.wrappedValue.dismiss() } } label: {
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

/// Notification de course : même habillage que le site (strasdrive.fr), mais les adresses
/// sont remplacées par une carte (bonhomme = prise en charge, point = arrivée, ligne GPS dorée).
struct OfferView: View {
    @EnvironmentObject var model: DriverModel
    let offer: JSON
    @State private var remaining: Int = 0
    @State private var duration: Int = 45
    private let timer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    private static func rgb(_ hex: UInt32, _ alpha: Double = 1) -> Color {
        Color(red: Double((hex >> 16) & 255) / 255, green: Double((hex >> 8) & 255) / 255, blue: Double(hex & 255) / 255, opacity: alpha)
    }
    private let cardTop = OfferView.rgb(0x11141D), cardBottom = OfferView.rgb(0x0B0D13)
    private let goldTitle = OfferView.rgb(0xF5C518), goldBorder = OfferView.rgb(0x3A3020)
    private let priceBorder = OfferView.rgb(0x4A3D1C), priceBg = OfferView.rgb(0x1D1B19)
    private let green = OfferView.rgb(0x2EE07B), greenDark = OfferView.rgb(0x16A34A)
    private let red = OfferView.rgb(0xFF3B5C), redBorder = OfferView.rgb(0xE11D48)
    private let soft = OfferView.rgb(0xA9ADB8)

    private var title: String {
        if offer.b("isChained") { return "Prochaine course" }
        if !(offer["airportReturn"] is NSNull) && offer["airportReturn"] != nil { return "Retour aéroport possible" }
        switch offer.s("rideClass") {
        case "economy": return "StrasDrive Go"
        case "comfort": return "StrasDrive Comfort"
        case "pet": return "StrasDrive Pet"
        case "xl": return "StrasDrive XL"
        default: return "Nouvelle course"
        }
    }
    private var payment: String { offer.s("paymentMethod", "wallet") }
    private var paymentIcon: String { payment == "cash" ? "banknote" : payment == "card" ? "creditcard" : "wallet.pass" }

    var body: some View {
        VStack(spacing: 0) {  // plein écran : la carte prend toute la place libre
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 10) {
                    Image(systemName: "calendar.badge.clock").font(.system(size: 20, weight: .semibold)).foregroundColor(goldTitle)
                    Text(title).font(.system(size: 20, weight: .bold)).foregroundColor(goldTitle).lineLimit(1).minimumScaleFactor(0.8)
                    Spacer()
                    Image(systemName: paymentIcon).font(.system(size: 22, weight: .semibold))
                        .foregroundColor(payment == "cash" ? green : Theme.text)
                        .accessibilityLabel(payment == "cash" ? "Paiement en espèces" : payment == "card" ? "Paiement par carte" : "Paiement portefeuille")
                    Button { decline() } label: {
                        Image(systemName: "xmark").font(.system(size: 18, weight: .semibold)).foregroundColor(Theme.text)
                            .frame(width: 44, height: 44).overlay(Circle().stroke(goldBorder, lineWidth: 1.5))
                    }.disabled(model.busy).accessibilityLabel("Refuser")
                }
                // Course très rentable (prioritaires) : carte verte, comme la notification.
                let best = offer.o("profitability").s("level") == "very_profitable"
                if best {
                    Text("★ Course très rentable").font(.system(size: 14, weight: .bold))
                        .foregroundColor(Color(red: 0.13, green: 0.77, blue: 0.37))
                        .frame(maxWidth: .infinity, alignment: .leading).padding(.top, 18)
                }
                HStack {
                    Text("Net chauffeur").font(.system(size: 15)).foregroundColor(Theme.text.opacity(0.9))
                    Spacer()
                    Text(euro(offer.d("earnings"))).font(.system(size: 34, weight: .heavy)).foregroundColor(green).minimumScaleFactor(0.6).lineLimit(1)
                }
                .padding(.horizontal, 16).padding(.vertical, 20)
                .background(best ? Color(red: 0.06, green: 0.14, blue: 0.09) : priceBg).clipShape(RoundedRectangle(cornerRadius: 20))
                .overlay(RoundedRectangle(cornerRadius: 20).stroke(best ? Color(red: 0.13, green: 0.77, blue: 0.37) : priceBorder, lineWidth: best ? 2 : 1))
                .padding(.top, best ? 8 : 22)
                Text("Prise en charge à \(max(1, offer.i("etaMinutes"))) min · \(kmLabel(offer.d("distanceToPickupMeters")))")
                    .font(.system(size: 14)).foregroundColor(soft).padding(.top, 16).padding(.bottom, 12)
                OfferMiniMap(offer: offer)
                    .frame(minHeight: 150, maxHeight: .infinity)
                    .clipShape(RoundedRectangle(cornerRadius: 20))
                    .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color.white.opacity(0.08), lineWidth: 1))
                    .accessibilityLabel("Carte : départ \(offer.o("pickup").s("address")), arrivée \(offer.o("dropoff").s("address"))")
                Text("\(kmLabel(offer.d("distanceMeters"))) · \(minutesLabel(offer.d("durationSeconds")))")
                    .font(.system(size: 14)).foregroundColor(soft).padding(.top, 12).padding(.bottom, 16)
                ErrorText(message: model.error)
                HStack(spacing: 12) {
                    Button { decline() } label: {
                        Text("Refuser").font(.system(size: 19, weight: .heavy)).foregroundColor(red).lineLimit(1).minimumScaleFactor(0.7)
                            .frame(maxWidth: .infinity).frame(height: 58)
                            .background(rgbBg(0x1C0D14)).clipShape(RoundedRectangle(cornerRadius: 18))
                            .overlay(RoundedRectangle(cornerRadius: 18).stroke(redBorder, lineWidth: 2))
                    }
                    .frame(maxWidth: .infinity)
                    Button { Task { _ = await model.rideAction(offer.s("rideId"), "accept") } } label: {
                        ZStack(alignment: .leading) {
                            rgbBg(0x12301F)
                            GeometryReader { g in
                                LinearGradient(colors: [greenDark, green], startPoint: .leading, endPoint: .trailing)
                                    .frame(width: g.size.width * CGFloat(min(1, Double(remaining) / Double(max(1, duration)))))
                                    .animation(.linear(duration: 1), value: remaining)
                            }
                            HStack { Spacer()
                                if model.busy { ProgressView().tint(.white) } else {
                                    Text("Accepter · \(remaining) s").font(.system(size: 19, weight: .heavy)).foregroundColor(.white).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7).padding(.horizontal, 6)
                                }
                                Spacer() }
                        }
                        .frame(height: 58).clipShape(RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(green, lineWidth: 2))
                    }
                    .frame(maxWidth: .infinity)
                    .disabled(model.busy || remaining == 0)
                }
            }
            .padding(.horizontal, 20).padding(.top, 22).padding(.bottom, 20)
            .background(LinearGradient(colors: [cardTop, cardBottom], startPoint: .top, endPoint: .bottom))
            .clipShape(RoundedRectangle(cornerRadius: 30))
            .overlay(RoundedRectangle(cornerRadius: 30).stroke(goldBorder, lineWidth: 1))
            .padding(.horizontal, 16).padding(.top, 10).padding(.bottom, 12)
        }
        .background(Theme.bg.ignoresSafeArea())
        .onAppear {
            let left = max(0, offer.i("expiresInSeconds"))
            remaining = left
            duration = max(1, left > 0 ? left : 45)
        }
        .onReceive(timer) { _ in if remaining > 0 { remaining -= 1 } }
    }

    private func rgbBg(_ hex: UInt32) -> Color { OfferView.rgb(hex) }
    private func decline() { Task { _ = await model.rideAction(offer.s("rideId"), "decline") } }
}

/// Réservation à l'avance : même fenêtre bleue que sur le site (« COURSE PLANIFIÉE »).
struct ReservationOfferView: View {
    @EnvironmentObject var model: DriverModel
    let reservation: JSON
    @State private var remaining = 45
    /// Positions GPS du départ / de l'arrivée + tracé, calculés à partir des adresses de la réservation.
    @State private var mapData: JSON?
    @State private var mapFailed = false
    private let timer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    private static func rgb(_ hex: UInt32, _ alpha: Double = 1) -> Color {
        Color(red: Double((hex >> 16) & 255) / 255, green: Double((hex >> 8) & 255) / 255, blue: Double(hex & 255) / 255, opacity: alpha)
    }
    private let blue = ReservationOfferView.rgb(0x60A5FA), blueSoft = ReservationOfferView.rgb(0x93C5FD)
    private let blueBorder = ReservationOfferView.rgb(0x4388E8), blueBox = ReservationOfferView.rgb(0x14243D)
    private let red = ReservationOfferView.rgb(0xFF3B5C), redBorder = ReservationOfferView.rgb(0xE11D48)
    private let soft = ReservationOfferView.rgb(0xA9ADB8)

    private var date: Date? {
        let raw = reservation.s("scheduled_at")
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: raw) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: raw)
    }
    private func format(_ pattern: String) -> String {
        guard let d = date else { return "" }
        let f = DateFormatter()
        f.locale = Locale(identifier: "fr_FR")
        f.timeZone = TimeZone(identifier: "Europe/Paris")
        f.dateFormat = pattern
        return f.string(from: d)
    }
    private var payment: String { reservation.s("payment_method", "wallet") }
    private var deadline: Double { reservation.d("deadline") }

    var body: some View {
        VStack(spacing: 0) {  // plein écran : la carte prend toute la place libre
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 10) {
                    Image(systemName: "calendar.badge.clock").font(.system(size: 20, weight: .semibold)).foregroundColor(blue)
                    Text("COURSE PLANIFIÉE").font(.system(size: 18, weight: .bold)).foregroundColor(blue).lineLimit(1).minimumScaleFactor(0.8)
                    Spacer()
                    Image(systemName: payment == "cash" ? "banknote" : "creditcard").font(.system(size: 22, weight: .semibold))
                        .foregroundColor(payment == "cash" ? ReservationOfferView.rgb(0x2EE07B) : Theme.text)
                    Button { model.dismissReservation() } label: {
                        Image(systemName: "xmark").font(.system(size: 18, weight: .semibold)).foregroundColor(Theme.text)
                            .frame(width: 44, height: 44).overlay(Circle().stroke(blueBorder.opacity(0.5), lineWidth: 1.5))
                    }.disabled(model.busy).accessibilityLabel("Fermer la demande")
                }
                // Date + heure et tarif sur une seule ligne compacte, pour que tout tienne à l'écran.
                HStack(alignment: .center, spacing: 12) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("PRISE EN CHARGE PRÉVUE").font(.system(size: 10, weight: .bold)).tracking(0.8).foregroundColor(blueSoft)
                        Text(date == nil ? "Date indisponible" : format("EEE d MMM")).font(.system(size: 15, weight: .bold)).foregroundColor(.white)
                            .lineLimit(1).minimumScaleFactor(0.8)
                        if date != nil { Text(format("HH:mm")).font(.system(size: 26, weight: .heavy)).foregroundColor(blue).monospacedDigit() }
                    }
                    Spacer(minLength: 8)
                    VStack(alignment: .trailing, spacing: 3) {
                        Text("Tarif estimé").font(.system(size: 12)).foregroundColor(Theme.text.opacity(0.85))
                        Text(reservation["estimated_price"] is NSNumber ? euro(reservation.d("estimated_price")) : "—")
                            .font(.system(size: 26, weight: .heavy)).foregroundColor(blue).lineLimit(1).minimumScaleFactor(0.6)
                    }
                }
                .padding(.horizontal, 14).padding(.vertical, 12)
                .background(blueBox).clipShape(RoundedRectangle(cornerRadius: 16))
                .overlay(RoundedRectangle(cornerRadius: 16).stroke(blue.opacity(0.25), lineWidth: 1))
                .padding(.top, 16)
                if !reservation.s("transport_type").isEmpty || !reservation.s("transport_number").isEmpty {
                    Label("\(transportLabel) \(reservation.s("transport_number"))", systemImage: transportIcon)
                        .font(.system(size: 14, weight: .semibold)).foregroundColor(blueSoft).padding(.top, 10)
                }
                if let data = mapData {
                    OfferMiniMap(offer: data)
                        .frame(minHeight: 150, maxHeight: .infinity)
                        .clipShape(RoundedRectangle(cornerRadius: 20))
                        .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color.white.opacity(0.08), lineWidth: 1))
                        .accessibilityLabel("Carte : départ \(reservation.s("pickup_address")), arrivée \(reservation.s("dropoff_address"))")
                        .padding(.top, 12)
                    if data.d("distanceMeters") > 0 {
                        Text("\(kmLabel(data.d("distanceMeters"))) · \(minutesLabel(data.d("durationSeconds")))")
                            .font(.system(size: 14)).foregroundColor(soft).padding(.top, 8)
                    }
                } else if mapFailed {
                    address(icon: "mappin.and.ellipse", tint: ReservationOfferView.rgb(0x2EE07B), title: "Départ", value: reservation.s("pickup_address")).padding(.top, 18)
                    address(icon: "flag", tint: red, title: "Arrivée", value: reservation.s("dropoff_address")).padding(.top, 14)
                    Spacer(minLength: 0)
                } else {
                    ZStack {
                        ReservationOfferView.rgb(0x1B1C20)
                        ProgressView().tint(blue)
                    }
                    .frame(minHeight: 150, maxHeight: .infinity).clipShape(RoundedRectangle(cornerRadius: 20)).padding(.top, 12)
                }
                ErrorText(message: model.error).padding(.top, 8)
                HStack(spacing: 12) {
                    Button { model.dismissReservation() } label: {
                        Text("Refuser").font(.system(size: 19, weight: .heavy)).foregroundColor(red).lineLimit(1).minimumScaleFactor(0.7)
                            .frame(maxWidth: .infinity).frame(height: 58)
                            .background(ReservationOfferView.rgb(0x1C0D14)).clipShape(RoundedRectangle(cornerRadius: 18))
                            .overlay(RoundedRectangle(cornerRadius: 18).stroke(redBorder, lineWidth: 2))
                    }
                    Button { Task { await model.acceptReservation() } } label: {
                        ZStack(alignment: .leading) {
                            blueBox
                            GeometryReader { g in
                                LinearGradient(colors: [ReservationOfferView.rgb(0x1D4ED8), ReservationOfferView.rgb(0x3B82F6)], startPoint: .leading, endPoint: .trailing)
                                    .frame(width: g.size.width * CGFloat(min(1, Double(remaining) / 45)))
                                    .animation(.linear(duration: 1), value: remaining)
                            }
                            HStack { Spacer()
                                if model.busy { ProgressView().tint(.white) } else {
                                    Text("Accepter · \(remaining) s").font(.system(size: 19, weight: .heavy)).foregroundColor(.white)
                                        .monospacedDigit().lineLimit(1).minimumScaleFactor(0.7).padding(.horizontal, 6)
                                }
                                Spacer() }
                        }
                        .frame(height: 58).clipShape(RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(blue, lineWidth: 2))
                    }
                    .disabled(model.busy || remaining == 0)
                }
                .padding(.top, 14)
            }
            .padding(.horizontal, 18).padding(.top, 16).padding(.bottom, 18)
            .background(LinearGradient(colors: [ReservationOfferView.rgb(0x111B2B), ReservationOfferView.rgb(0x0C1018)], startPoint: .top, endPoint: .bottom))
            .clipShape(RoundedRectangle(cornerRadius: 30))
            .overlay(RoundedRectangle(cornerRadius: 30).stroke(blueBorder, lineWidth: 1))
            .padding(.horizontal, 16).padding(.top, 10).padding(.bottom, 12)
        }
        .background(Theme.bg.ignoresSafeArea())
        .onAppear { tick() }
        .onReceive(timer) { _ in tick() }
        .task(id: reservation.s("id")) {
            mapData = nil; mapFailed = false
            if let data = await ReservationRoute.load(id: reservation.s("id"), pickup: reservation.s("pickup_address"), dropoff: reservation.s("dropoff_address")) {
                mapData = data
            } else { mapFailed = true }
        }
    }

    private func tick() {
        let left = deadline > 0 ? Int((deadline - Date().timeIntervalSince1970).rounded(.up)) : 45
        remaining = max(0, min(45, left))
        if remaining == 0 && !model.busy { model.dismissReservation(expired: true) }
    }

    private var transportLabel: String {
        switch reservation.s("transport_type") {
        case "flight", "plane", "avion": return "Vol"
        case "train": return "Train"
        default: return reservation.s("transport_type").capitalized
        }
    }
    private var transportIcon: String { ["flight", "plane", "avion"].contains(reservation.s("transport_type")) ? "airplane" : "tram.fill" }

    private func address(icon: String, tint: Color, title: String, value: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon).font(.system(size: 17, weight: .semibold)).foregroundColor(tint).frame(width: 22)
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.system(size: 13)).foregroundColor(soft)
                Text(value.isEmpty ? "—" : value).font(.system(size: 16)).foregroundColor(Theme.text).fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

/// Adresses de réservation → positions GPS (recherche d'adresse du site) + tracé routier Mapbox.
/// Si le tracé échoue, la carte relie quand même les deux points en ligne droite.
@MainActor
enum ReservationRoute {
    private static var cache: [String: JSON] = [:]

    static func load(id: String, pickup: String, dropoff: String) async -> JSON? {
        if let hit = cache[id] { return hit }
        guard let a = await geocode(pickup), let b = await geocode(dropoff) else { return nil }
        var data: JSON = [
            "rideId": "reservation-\(id)",
            "pickup": ["address": pickup, "lat": a.latitude, "lng": a.longitude],
            "dropoff": ["address": dropoff, "lat": b.latitude, "lng": b.longitude],
        ]
        if let route = await directions(a, b) {
            data["routeGeometry"] = route.0
            data["distanceMeters"] = route.1
            data["durationSeconds"] = route.2
        }
        cache[id] = data
        return data
    }

    private static func geocode(_ address: String) async -> CLLocationCoordinate2D? {
        let q = address.trimmingCharacters(in: .whitespacesAndNewlines)
        guard q.count >= 3 else { return nil }
        let enc = q.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? q
        if let res = try? await NativeAPI.shared.call("GET", "/geo/search?q=\(enc)"), let first = res.a("results").first {
            let c = CLLocationCoordinate2D(latitude: first.d("lat"), longitude: first.d("lng"))
            if CLLocationCoordinate2DIsValid(c), !(c.latitude == 0 && c.longitude == 0) { return c }
        }
        // Secours : géocodeur d'Apple.
        if let marks = try? await CLGeocoder().geocodeAddressString(q), let loc = marks.first?.location { return loc.coordinate }
        return nil
    }

    private static func directions(_ a: CLLocationCoordinate2D, _ b: CLLocationCoordinate2D) async -> ([[Double]], Double, Double)? {
        guard let token = Bundle.main.object(forInfoDictionaryKey: "MBXAccessToken") as? String, !token.isEmpty else { return nil }
        let coords = "\(a.longitude),\(a.latitude);\(b.longitude),\(b.latitude)"
        guard var comps = URLComponents(string: "https://api.mapbox.com/directions/v5/mapbox/driving-traffic/\(coords)") else { return nil }
        comps.queryItems = [URLQueryItem(name: "geometries", value: "geojson"), URLQueryItem(name: "overview", value: "full"),
                            URLQueryItem(name: "access_token", value: token)]
        guard let url = comps.url, let result = try? await URLSession.shared.data(from: url),
              (result.1 as? HTTPURLResponse)?.statusCode == 200,
              let json = (try? JSONSerialization.jsonObject(with: result.0)) as? JSON,
              let route = (json["routes"] as? [JSON])?.first,
              let raw = route.o("geometry")["coordinates"] as? [[Double]], raw.count >= 2 else { return nil }
        return (raw, route.d("distance"), route.d("duration"))
    }
}

/// Carte de l'offre : même style sombre Mapbox, même ligne GPS dorée (#d4af37) que l'app.
/// La carte est posée dans un conteneur UIKit à sa vraie taille dès la création, et elle se recadre
/// à chaque changement de taille tant que le chauffeur ne l'a pas touchée.
struct OfferMiniMap: UIViewRepresentable {
    let offer: JSON

    private var pickup: CLLocationCoordinate2D? { Self.coord(offer.o("pickup")) }
    private var dropoff: CLLocationCoordinate2D? { Self.coord(offer.o("dropoff")) }

    private static func coord(_ p: JSON) -> CLLocationCoordinate2D? {
        guard p["lat"] != nil, p["lng"] != nil, !(p["lat"] is NSNull), !(p["lng"] is NSNull) else { return nil }
        let c = CLLocationCoordinate2D(latitude: p.d("lat"), longitude: p.d("lng"))
        return CLLocationCoordinate2DIsValid(c) && !(c.latitude == 0 && c.longitude == 0) ? c : nil
    }

    /// Géométrie GeoJSON du trajet ([[lng, lat], …]) envoyée avec l'offre ; sinon ligne droite.
    private var line: [CLLocationCoordinate2D] {
        let raw = (offer["routeGeometry"] as? [Any]) ?? []
        let pts: [CLLocationCoordinate2D] = raw.compactMap { item in
            guard let pair = item as? [Any], pair.count >= 2,
                  let lng = (pair[0] as? NSNumber)?.doubleValue, let lat = (pair[1] as? NSNumber)?.doubleValue else { return nil }
            return CLLocationCoordinate2D(latitude: lat, longitude: lng)
        }
        if pts.count >= 2 { return pts }
        if let a = pickup, let b = dropoff { return [a, b] }
        return []
    }

    func makeUIView(context: Context) -> OfferMapContainer {
        let screen = UIScreen.main.bounds.width
        let initial = CGRect(x: 0, y: 0, width: max(200, screen - 72), height: 300)
        let center = pickup ?? NativeLocation.shared.last?.coordinate ?? CLLocationCoordinate2D(latitude: 48.5734, longitude: 7.7521)
        let map = MapView(frame: initial, mapInitOptions: MapInitOptions(cameraOptions: CameraOptions(center: center, zoom: 13), styleURI: .dark))
        map.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        map.ornaments.options.scaleBar.visibility = .hidden
        map.ornaments.options.compass.visibility = .hidden
        map.ornaments.options.logo.position = .bottomLeft
        map.ornaments.options.logo.margins = CGPoint(x: 8, y: 6)
        map.ornaments.options.attributionButton.position = .bottomRight
        map.ornaments.options.attributionButton.margins = CGPoint(x: 6, y: 4)
        // Un doigt = déplacer, pincer = zoomer/dézoomer (zoom centré sous les doigts), double tap = zoom.
        map.gestures.options.panEnabled = true
        map.gestures.options.pinchEnabled = true
        map.gestures.options.pinchPanEnabled = false
        map.gestures.options.simultaneousRotateAndPinchZoomEnabled = false
        map.gestures.options.rotateEnabled = false
        map.gestures.options.pitchEnabled = false
        map.gestures.options.doubleTapToZoomInEnabled = true
        map.gestures.options.doubleTouchToZoomOutEnabled = false
        map.gestures.options.quickZoomEnabled = false
        map.gestures.options.focalPoint = nil

        let box = OfferMapContainer(frame: initial, map: map)
        let c = context.coordinator
        c.box = box
        box.onResize = { [weak c] in c?.fitIfUntouched() }

        // Tant qu'un doigt touche la carte, la page autour ne défile plus ; la carte arrête aussi de se recadrer seule.
        let lock = ScrollLockGesture(target: nil, action: nil)
        lock.delegate = c
        lock.onTouch = { [weak c] in c?.touched = true }
        map.addGestureRecognizer(lock)

        // Bouton « recentrer » : revient sur le trajet complet.
        let recenter = UIButton(type: .system)
        recenter.setImage(UIImage(systemName: "scope", withConfiguration: UIImage.SymbolConfiguration(pointSize: 16, weight: .semibold)), for: .normal)
        recenter.tintColor = .white
        recenter.backgroundColor = UIColor(red: 11 / 255, green: 13 / 255, blue: 19 / 255, alpha: 0.85)
        recenter.layer.cornerRadius = 19
        recenter.layer.borderWidth = 1
        recenter.layer.borderColor = UIColor.white.withAlphaComponent(0.15).cgColor
        recenter.accessibilityLabel = "Recentrer sur le trajet"
        recenter.translatesAutoresizingMaskIntoConstraints = false
        box.addSubview(recenter)
        NSLayoutConstraint.activate([
            recenter.widthAnchor.constraint(equalToConstant: 38), recenter.heightAnchor.constraint(equalToConstant: 38),
            recenter.topAnchor.constraint(equalTo: box.topAnchor, constant: 10),
            recenter.trailingAnchor.constraint(equalTo: box.trailingAnchor, constant: -10),
        ])
        recenter.addAction(UIAction { [weak c] _ in c?.fit(animated: true) }, for: .touchUpInside)

        c.lines = map.annotations.makePolylineAnnotationManager()
        c.points = map.annotations.makePointAnnotationManager()
        c.loaded = map.mapboxMap.onMapLoaded.observeNext { [weak c] _ in c?.fitIfUntouched() }
        return box
    }

    func updateUIView(_ box: OfferMapContainer, context: Context) {
        let c = context.coordinator
        let key = offer.s("rideId")
        guard key != c.key else { return }
        c.key = key
        c.touched = false
        let route = line
        if route.count >= 2 {
            var outline = PolylineAnnotation(lineCoordinates: route)
            outline.lineColor = StyleColor(UIColor.black.withAlphaComponent(0.45))
            outline.lineWidth = 8
            outline.lineJoin = .round
            var gold = PolylineAnnotation(lineCoordinates: route)
            gold.lineColor = StyleColor(UIColor(red: 212 / 255, green: 175 / 255, blue: 55 / 255, alpha: 1))
            gold.lineWidth = 5
            gold.lineJoin = .round
            c.lines?.annotations = [outline, gold]
        } else {
            c.lines?.annotations = []
        }
        var marks: [PointAnnotation] = []
        if let b = dropoff ?? route.last {
            var a = PointAnnotation(coordinate: b)
            a.image = .init(image: Self.destinationImage(), name: "offer-dropoff")
            marks.append(a)
        }
        if let p = pickup ?? route.first {
            var a = PointAnnotation(coordinate: p)
            a.image = .init(image: Self.pickupImage(), name: "offer-pickup")
            marks.append(a)
        }
        c.points?.annotations = marks
        var all = route
        if let p = pickup { all.append(p) }
        if let d = dropoff { all.append(d) }
        c.coords = all
        c.fitIfUntouched()
        DispatchQueue.main.async { c.fitIfUntouched() }
    }

    /// Bonhomme (prise en charge) : rond vert, silhouette sombre.
    private static func pickupImage() -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 40, height: 40)).image { _ in
            let ring = UIBezierPath(ovalIn: CGRect(x: 2, y: 2, width: 36, height: 36))
            UIColor(red: 46 / 255, green: 224 / 255, blue: 123 / 255, alpha: 1).setFill(); ring.fill()
            UIColor(red: 11 / 255, green: 13 / 255, blue: 19 / 255, alpha: 1).setStroke(); ring.lineWidth = 3; ring.stroke()
            UIColor(red: 11 / 255, green: 13 / 255, blue: 19 / 255, alpha: 1).setFill()
            UIBezierPath(ovalIn: CGRect(x: 15.5, y: 9, width: 9, height: 9)).fill()
            let body = UIBezierPath()
            body.move(to: CGPoint(x: 12, y: 30))
            body.addCurve(to: CGPoint(x: 28, y: 30), controlPoint1: CGPoint(x: 12, y: 18), controlPoint2: CGPoint(x: 28, y: 18))
            body.close(); body.fill()
        }
    }

    /// Point (arrivée) : rond sombre cerclé de blanc, centre blanc.
    private static func destinationImage() -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 32, height: 32)).image { _ in
            let ring = UIBezierPath(ovalIn: CGRect(x: 3, y: 3, width: 26, height: 26))
            UIColor(red: 11 / 255, green: 13 / 255, blue: 19 / 255, alpha: 1).setFill(); ring.fill()
            UIColor.white.setStroke(); ring.lineWidth = 3; ring.stroke()
            UIColor.white.setFill()
            UIBezierPath(ovalIn: CGRect(x: 10.5, y: 10.5, width: 11, height: 11)).fill()
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        var lines: PolylineAnnotationManager?
        var points: PointAnnotationManager?
        var key = ""
        var coords: [CLLocationCoordinate2D] = []
        weak var box: OfferMapContainer?
        var loaded: Any?
        var touched = false

        func fitIfUntouched() { if !touched { fit(animated: false) } }

        /// Cadre départ + arrivée + trajet au centre de la carte, avec une marge autour.
        func fit(animated: Bool) {
            guard let box = box, !coords.isEmpty else { return }
            let map = box.map
            let size = map.bounds.size
            guard size.width > 50, size.height > 50 else { return }
            let lats = coords.map { $0.latitude }, lngs = coords.map { $0.longitude }
            let minLat = lats.min()!, maxLat = lats.max()!, minLng = lngs.min()!, maxLng = lngs.max()!
            // Centre en Mercator (exact même quand le trajet est haut/bas).
            func mercY(_ lat: Double) -> Double { log(tan(.pi / 4 + lat * .pi / 360)) }
            func latFromY(_ y: Double) -> Double { (2 * atan(exp(y)) - .pi / 2) * 180 / .pi }
            let yMin = mercY(minLat), yMax = mercY(maxLat)
            let center = CLLocationCoordinate2D(latitude: latFromY((yMin + yMax) / 2), longitude: (minLng + maxLng) / 2)
            let pad: Double = 48
            let w = max(40, Double(size.width) - pad * 2), h = max(40, Double(size.height) - pad * 2)
            // Au zoom z, le monde fait 512·2^z points de large (tuiles Mapbox).
            let spanX = max((maxLng - minLng) / 360, 0.000_002)
            let spanY = max((yMax - yMin) / (2 * .pi), 0.000_002)
            let zoom = max(3, min(16, min(log2(w / (512 * spanX)), log2(h / (512 * spanY)))))
            let target = CameraOptions(center: center, padding: .zero, zoom: CGFloat(zoom), bearing: 0, pitch: 0)
            if animated { _ = map.camera.ease(to: target, duration: 0.45) } else { map.mapboxMap.setCamera(to: target) }
        }

        func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
    }
}

/// Conteneur de la carte : garde la carte à la taille exacte de son cadre SwiftUI.
final class OfferMapContainer: UIView {
    let map: MapView
    var onResize: (() -> Void)?
    private var lastSize: CGSize = .zero

    init(frame: CGRect, map: MapView) {
        self.map = map
        super.init(frame: frame)
        clipsToBounds = true
        map.frame = bounds
        addSubview(map)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func layoutSubviews() {
        super.layoutSubviews()
        if map.frame != bounds { map.frame = bounds }
        if bounds.size != lastSize, bounds.width > 50, bounds.height > 50 {
            lastSize = bounds.size
            map.layoutIfNeeded()
            onResize?()
        }
    }
}

/// Bloque le défilement des ScrollView parentes tant qu'un doigt touche la carte,
/// sans gêner les gestes de la carte (déplacer, pincer, pivoter).
final class ScrollLockGesture: UIGestureRecognizer {
    private var locked: [UIScrollView] = []
    var onTouch: (() -> Void)?

    override init(target: Any?, action: Selector?) {
        super.init(target: target, action: action)
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        onTouch?()
        if locked.isEmpty {
            var v = view?.superview
            while let current = v {
                if let scroll = current as? UIScrollView, scroll.isScrollEnabled {
                    scroll.isScrollEnabled = false
                    locked.append(scroll)
                }
                v = current.superview
            }
        }
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) { finishIfDone(event) }
    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) { finishIfDone(event) }

    private func finishIfDone(_ event: UIEvent) {
        let stillDown = event.allTouches?.contains { t in t.view?.isDescendant(of: view ?? UIView()) == true && t.phase != .ended && t.phase != .cancelled } ?? false
        if !stillDown { unlock(); state = .failed }
    }

    override func reset() { super.reset(); unlock() }

    private func unlock() {
        locked.forEach { $0.isScrollEnabled = true }
        locked.removeAll()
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
                    // Course acceptée : le guidage Mapbox intégré (carte + volet comme sur le site) s'ouvre tout seul.
                    .onAppear { NativeGuidance.shared.autoBegin(ride: ride) { guideError = $0 } }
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
    @State private var titleTaps = 0
    @State private var lastTitleTap = Date.distantPast
    @State private var logsOpen = false

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    // 5 appuis rapides sur « Menu » : journal de l'app (diagnostic).
                    Text("Menu").font(.system(size: 30, weight: .bold)).foregroundColor(Theme.text).padding(.top, 6)
                        .contentShape(Rectangle())
                        .onTapGesture {
                            let now = Date()
                            titleTaps = now.timeIntervalSince(lastTitleTap) < 1.2 ? titleTaps + 1 : 1
                            lastTitleTap = now
                            if titleTaps >= 5 { titleTaps = 0; logsOpen = true }
                        }
                        .sheet(isPresented: $logsOpen) { AppLogView() }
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
                        tile(VehicleView(), "car", "Mon véhicule", "Plaque, fiche et photos")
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
            // L’administration n’est accessible que depuis un navigateur (jamais dans l’appli).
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

// MARK: - Journal de l'app (5 appuis sur « Menu »)

struct AppLogView: View {
    @Environment(\.presentationMode) private var presentation
    @State private var lines: [[String: Any]] = []
    @State private var filter = "tout"
    @State private var sharing = false
    private let timer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    private var shown: [[String: Any]] {
        let l = filter == "tout" ? lines : lines.filter { ($0["level"] as? String) == filter || (filter == "error" && ($0["level"] as? String) == "crash") }
        return Array(l.reversed())
    }

    private var asText: String {
        "StrasDrive \(AppLog.appVersion) — \(AppLog.model) iOS \(UIDevice.current.systemVersion)\n" +
        lines.map { "\($0["at"] as? String ?? "") [\($0["level"] as? String ?? "")] \($0["message"] as? String ?? "")  (\($0["origin"] as? String ?? ""))" }
            .joined(separator: "\n")
    }

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            VStack(spacing: 10) {
                HStack {
                    Text("Journal de l'app").font(.system(size: 20, weight: .bold)).foregroundColor(Theme.text)
                    Spacer()
                    Button { sharing = true } label: { Image(systemName: "square.and.arrow.up").foregroundColor(Theme.gold) }
                        .accessibilityLabel("Partager le journal")
                    Button { presentation.wrappedValue.dismiss() } label: {
                        Image(systemName: "xmark").foregroundColor(Theme.text).frame(width: 36, height: 36).background(Color.white.opacity(0.1)).clipShape(Circle())
                    }.accessibilityLabel("Fermer")
                }
                Picker("", selection: $filter) {
                    Text("Tout").tag("tout")
                    Text("Erreurs").tag("error")
                    Text("Crashs").tag("crash")
                }.pickerStyle(SegmentedPickerStyle())
                Text("\(lines.count) lignes gardées sur ce téléphone · envoi au serveur toutes les 5 s")
                    .font(.system(size: 12)).foregroundColor(Theme.muted).frame(maxWidth: .infinity, alignment: .leading)
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 8) {
                        ForEach(Array(shown.enumerated()), id: \.offset) { _, l in
                            let level = l["level"] as? String ?? "info"
                            VStack(alignment: .leading, spacing: 2) {
                                Text("\(String((l["at"] as? String ?? "").prefix(19)).replacingOccurrences(of: "T", with: " ")) · \(level.uppercased())")
                                    .font(.system(size: 11, weight: .semibold, design: .monospaced))
                                    .foregroundColor(level == "crash" || level == "error" ? Theme.danger : Theme.muted)
                                Text(l["message"] as? String ?? "").font(.system(size: 13, design: .monospaced))
                                    .foregroundColor(level == "crash" ? Theme.danger : Theme.text).textSelection(.enabled)
                            }
                            .padding(8).frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color.white.opacity(level == "crash" ? 0.08 : 0.04)).clipShape(RoundedRectangle(cornerRadius: 8))
                        }
                    }
                }
            }
            .padding(16)
        }
        .onAppear { lines = AppLog.shared.history() }
        .onReceive(timer) { _ in lines = AppLog.shared.history() }
        .sheet(isPresented: $sharing) { LogShareSheet(text: asText) }
    }
}

private struct LogShareSheet: UIViewControllerRepresentable {
    let text: String
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [text], applicationActivities: nil)
    }
    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}
